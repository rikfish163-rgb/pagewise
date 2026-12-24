export function projectName(value:unknown){
  if(typeof value!=='string')return '';
  const name=value.trim();
  return name.length<=100&&!/[\x00-\x1f\x7f]/.test(name)?name:'';
}

const exists=`(EXISTS(SELECT 1 FROM study_projects WHERE owner=?1 AND name=?2)
  OR EXISTS(SELECT 1 FROM documents WHERE owner=?1 AND course=?2))`;

// Only application-owned course keys move. Ledger details and note snapshots stay historical.
const courseTables=[
  'documents','course_skill_bindings','external_sync_links','study_flashcard_schedules',
  'study_review_logs','study_focus_sessions','study_exam_papers','memory_mastery','memory_topic_state',
  'memory_concept_aliases','memory_topic_edges','memory_signal_events','study_diagnostic_sessions',
  'memory_search_docs','memory_fts',
];

export async function studyTables(db:D1Database){
  const rows=await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>();
  return new Set(rows.results.map(row=>row.name));
}

export async function manageProject(db:D1Database,owner:string,input:unknown){
  const reply=(error:string,status:number)=>({body:{error},status});
  const v=input as {action?:unknown;project?:unknown;target?:unknown}|null;
  const from=projectName(v?.project);
  const target=projectName(v?.target);
  const rename=v?.action==='rename';
  if(!from||(!rename&&v?.action!=='delete')||(v?.target!==undefined&&!target)||(rename&&!target)||from===target)
    return reply('请选择有效的项目或输入不同的项目名。',400);

  const check=(name:string)=>db.prepare('SELECT '+exists+' AS present').bind(owner,name).first<{present:number}>();
  if(!(await check(from))?.present)return reply('这个项目已不存在，请刷新后重试。',404);
  const targetExists=target?Boolean((await check(target))?.present):false;
  if(target&&targetExists===rename)
    return reply(rename?'已有同名项目。':'目标项目已不存在，请重新选择。',409);
  if(!target&&(await db.prepare('SELECT 1 FROM documents WHERE owner=? AND course=? LIMIT 1').bind(owner,from).first()))
    return reply('项目仍有资料，请先选择移入的项目。',409);

  const tables=await studyTables(db);
  const hasTopicState=tables.has('memory_topic_state');
  const removeEmpty=db.prepare(`DELETE FROM study_projects WHERE owner=?1 AND name=?2
    AND NOT EXISTS(SELECT 1 FROM documents WHERE owner=?1 AND course=?2)`).bind(owner,from);
  if(!target){
    const abandoned=`NOT ${exists}`;
    const cleanup=['memory_jobs','memory_mastery','memory_topic_state','memory_concept_aliases','memory_topic_edges',
      'memory_signal_events','memory_search_docs','memory_fts','study_diagnostic_sessions','course_skill_bindings','external_sync_links'];
    await db.batch([removeEmpty,...cleanup.filter(table=>tables.has(table)).map(table=>
      db.prepare(`DELETE FROM ${table} WHERE owner=?1 AND course=?2 AND ${abandoned}`).bind(owner,from))]);
    if((await check(from))?.present)return reply('项目仍有资料，请先选择移入的项目。',409);
    return {body:{name:from},status:200};
  }

  // Each statement shares one D1 transaction. A stale source, taken rename, or
  // missing destination fails a NOT NULL/unique constraint and rolls back the move.
  const sourceGuard=rename?db.prepare(`INSERT INTO study_projects(owner,name)
    VALUES(?1,CASE WHEN ${exists}
      AND NOT EXISTS(SELECT 1 FROM documents WHERE owner=?1 AND course=?3)
      THEN ?3 END)`).bind(owner,from,target):
    db.prepare(`INSERT INTO study_projects(owner,name)
      VALUES(?1,CASE WHEN ${exists} THEN ?2 END) ON CONFLICT(owner,name) DO NOTHING`).bind(owner,target);

  // Rename in place so new columns (including mastery timestamps, FSRS and BKT)
  // survive without needing to enumerate them in the existing merge policy.
  const moves=courseTables.filter(table=>tables.has(table)&&(rename||
    !['memory_mastery','memory_topic_state','course_skill_bindings','external_sync_links'].includes(table)))
    .map(table=>db.prepare(`UPDATE ${table} SET course=? WHERE owner=? AND course=?`).bind(target,owner,from));
  if(tables.has('study_note_sources'))moves.push(
    db.prepare('UPDATE study_note_sources SET project=? WHERE owner=? AND project=?').bind(target,owner,from));
  if(!rename&&tables.has('memory_mastery'))moves.push(
      db.prepare(`INSERT INTO memory_mastery(owner,course,topic_key)
        SELECT owner,?,topic_key FROM memory_mastery WHERE owner=? AND course=?
        ON CONFLICT(owner,course,topic_key) DO NOTHING`).bind(target,owner,from),
      db.prepare('DELETE FROM memory_mastery WHERE owner=? AND course=?').bind(owner,from),
  );
  if(!rename&&hasTopicState)moves.push(
        db.prepare(`INSERT INTO memory_topic_state(owner,course,topic_key,mastery_score,weakness_score,gap_count,progress_count,practice_count,last_gap_at,last_progress_at,last_reviewed_at,next_review_at,summary,updated_at)
          SELECT owner,?,topic_key,mastery_score,weakness_score,gap_count,progress_count,practice_count,last_gap_at,last_progress_at,last_reviewed_at,next_review_at,summary,updated_at
          FROM memory_topic_state WHERE owner=? AND course=?
          ON CONFLICT(owner,course,topic_key) DO UPDATE SET
            mastery_score=MIN(memory_topic_state.mastery_score,excluded.mastery_score),
            weakness_score=MAX(memory_topic_state.weakness_score,excluded.weakness_score),
            gap_count=memory_topic_state.gap_count+excluded.gap_count,
            progress_count=memory_topic_state.progress_count+excluded.progress_count,
            practice_count=memory_topic_state.practice_count+excluded.practice_count,
            last_gap_at=MAX(COALESCE(memory_topic_state.last_gap_at,0),COALESCE(excluded.last_gap_at,0)),
            last_progress_at=MAX(COALESCE(memory_topic_state.last_progress_at,0),COALESCE(excluded.last_progress_at,0)),
            last_reviewed_at=MAX(COALESCE(memory_topic_state.last_reviewed_at,0),COALESCE(excluded.last_reviewed_at,0)),
            next_review_at=COALESCE(MIN(memory_topic_state.next_review_at,excluded.next_review_at),memory_topic_state.next_review_at,excluded.next_review_at),
            summary=COALESCE(memory_topic_state.summary,excluded.summary),
            updated_at=MAX(memory_topic_state.updated_at,excluded.updated_at)`).bind(target,owner,from),
        db.prepare('DELETE FROM memory_topic_state WHERE owner=? AND course=?').bind(owner,from),
  );
  if(tables.has('memory_jobs'))moves.push(
    db.prepare('DELETE FROM memory_jobs WHERE owner=? AND course IN (?,?)').bind(owner,from,target));
  try{
    await db.batch([sourceGuard,...moves,removeEmpty]);
  }catch(error){
    if(error instanceof Error&&/constraint|unique/i.test(error.message))return reply('项目已变更，请刷新后重试。',409);
    throw error;
  }
  return {body:{name:from,target},status:200};
}
