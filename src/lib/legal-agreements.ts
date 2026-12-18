import type { Locale } from './i18n';

export type AgreementKind = 'terms' | 'privacy';

export interface AgreementSection {
  heading: string;
  paragraphs: string[];
}

export interface AgreementDocument {
  title: string;
  updatedAt: string;
  lead: string;
  sections: AgreementSection[];
}

const TERMS_ZH: AgreementDocument = {
  title: 'Pagewise（页边）用户服务协议',
  updatedAt: '最后更新：2026 年 12 月',
  lead: '欢迎使用 Pagewise（页边）学习阅读与 AI 辅助工具服务（以下简称“本服务”或“本平台”）。在您勾选同意、注册账号或使用本服务前，请仔细阅读并充分理解本协议全部条款，特别是免除或限制责任、用户行为规范及解释权相关条款。',
  sections: [
    {
      heading: '一、协议的确认与接受',
      paragraphs: [
        '1. 您在登录或注册页面勾选“我已阅读并同意《用户服务协议》与《隐私政策》”，或实际访问、使用本服务的，即视为您已充分阅读、理解并同意接受本协议的全部内容，本协议即在您与本平台运营方之间产生法律约束力。',
        '2. 若您未满 18 周岁或不具备完全民事行为能力，请在法定监护人的陪同与同意下阅读本协议并使用本服务。',
      ],
    },
    {
      heading: '二、服务说明与 AI 生成内容免责',
      paragraphs: [
        '1. 本平台提供 PDF/PPTX 讲义阅读、页边批注、笔记整理、知识图谱及 AI 辅助问答与练习等学习效率工具。',
        '2. 本服务中的 AI 回答、公式核验、知识点归纳、自测题目与解析等内容均由人工智能模型自动生成，可能存在误差、遗漏或“幻觉”，仅供学习参考，不构成任何学术权威结论、考试成绩保证、法律、医疗或其他专业建议。',
        '3. 您应对 AI 生成内容的准确性自行核验，并严格遵守所在院校或机构的学术规范与诚信要求；因直接采信或不当使用 AI 输出所产生的一切后果，由您自行承担。',
      ],
    },
    {
      heading: '三、账号管理与用户内容规范',
      paragraphs: [
        '1. 您应妥善保管账号凭据及第三方登录授权，对您账号下的全部操作与内容承担全部责任。不得出租、出借、恶意批量注册或通过自动化脚本滥用本服务。',
        '2. 您上传的 PDF、PPTX 等讲义文件及创建的笔记、讨论内容，须保证您拥有合法使用权或已获合法授权，不得侵犯任何第三方的著作权、商标权、隐私权、商业秘密或其他合法权益，亦不得包含任何违反适用法律法规或公序良俗的内容。',
        '3. 如因您上传的内容或使用行为引发任何版权投诉、侵权纠纷、行政处罚或第三方索赔，全部法律责任与经济损失均由您自行承担；本平台有权在不另行通知的情况下删除相关内容，并视情形暂停、限制或终止您的账号服务。',
      ],
    },
    {
      heading: '四、积分规则与第三方服务声明',
      paragraphs: [
        '1. 本平台可能提供站点默认模型积分、免费额度或增值配额，相关计量标准、单价与赠与规则可能随上游成本及运营策略动态调整，具体以页面实际展示为准。',
        '2. 若您选择接入个人 API 密钥、第三方大模型服务商、第三方登录（如 Google、GitHub、Microsoft、X、LINUX DO）或外部同步工具（如 Notion、Obsidian），该等服务由相应第三方独立提供并受其服务条款约束。本平台不对第三方服务的可用性、响应质量、计费策略、账号封禁或数据安全承担任何责任。',
      ],
    },
    {
      heading: '五、服务变更、中断与责任限制',
      paragraphs: [
        '1. 本服务按“现状”和“现有可用”状态提供。本平台有权根据运营与技术需要，随时对服务功能、存储上限、接口能力或计费方式进行升级、调整、暂停或终止，且无需就此对您或任何第三方承担赔偿责任。',
        '2. 鉴于网络及云服务的特殊性，因不可抗力、电信或网络故障、云基础设施异常、上游 AI 模型中断、系统维护或第三方攻击等非本平台故意原因导致的服务中断、延迟、同步失败或数据丢失，在适用法律允许的最大范围内，本平台不承担任何直接、间接、附带或惩罚性赔偿责任。建议您对重要讲义与笔记做好本地备份。',
      ],
    },
    {
      heading: '六、知识产权、协议修订与最终解释权',
      paragraphs: [
        '1. 本平台的程序代码、界面设计、品牌标识及官方文案等全部知识产权均归 Pagewise（页边）运营方所有，未经书面许可不得复制、反向工程、转售或用于商业用途。',
        '2. 本平台运营方有权根据业务发展与法律法规变化适时修订本协议，并在登录页或站点内公布更新版本。更新后的协议一经公布即生效，若您继续使用本服务，即视为接受修订后的协议。',
        '3. 在适用法律允许的最大范围内，本协议的修改权、更新权及最终解释权均归 Pagewise（页边）运营方所有。',
      ],
    },
  ],
};

const PRIVACY_ZH: AgreementDocument = {
  title: 'Pagewise（页边）隐私政策',
  updatedAt: '最后更新：2026 年 12 月',
  lead: '本隐私政策说明 Pagewise（页边）在您使用登录注册、文档阅读、云端同步与 AI 辅助学习功能时如何收集、使用、存储和保护您的相关信息。',
  sections: [
    {
      heading: '一、我们收集的信息',
      paragraphs: [
        '1. 账号与身份信息：当您通过邮箱注册/登录或使用第三方 OAuth 登录时，我们会收集您的邮箱地址、昵称及第三方平台返回的必要身份标识，用于建立和维护您的专属账号。',
        '2. 学习内容与同步数据：当您上传 PDF/PPTX 讲义、创建高亮批注、页边讨论、笔记、知识图谱或闪卡记录时，相关文件与结构化数据会保存在您的账号空间下以实现跨设备访问。',
        '3. 基础运行与安全日志：为防范恶意请求、保障服务稳定及履行安全义务，系统可能记录必要的访问时间、接口状态、人机校验结果及故障诊断信息。',
      ],
    },
    {
      heading: '二、信息的使用与存储',
      paragraphs: [
        '1. 我们仅将您的信息用于提供文档阅读、云端同步、AI 问答、学习记忆整理、积分计量与安全风控等核心功能，不会向无关第三方出售您的个人数据。',
        '2. 您的文档与学习记录依托云端存储服务保存；若您在设置中配置个人 API 密钥或端到端加密备份，密钥会按平台安全机制加密存储或仅按您的配置流转。',
      ],
    },
    {
      heading: '三、第三方服务与数据流转',
      paragraphs: [
        '1. 当您主动发起 AI 问答、公式提取、笔记整理或知识关联分析时，您所选中的文本片段、页码上下文或截图将被发送至当前选用的模型服务商（站点默认上游或您自行配置的个人 API）以生成回复。',
        '2. 当您授权连接 Notion、Obsidian 或第三方登录服务时，仅会在您主动触发的范围内交换必要数据，相关第三方的数据处理行为受其各自隐私政策约束。',
      ],
    },
    {
      heading: '四、您的数据管理与风险提示',
      paragraphs: [
        '1. 您可在应用内随时删除已上传的讲义、讨论记录、批注与笔记，或移除已绑定的个人 API 配置。',
        '2. 请妥善保管账号密码及个人 API 密钥。因您自身设备安全问题、凭据泄露或第三方基础设施故障引发的数据风险，在适用法律允许的范围内由您自行承担。',
      ],
    },
    {
      heading: '五、政策更新与解释权',
      paragraphs: [
        '本平台运营方有权根据产品演进与监管要求适时更新本隐私政策，更新后继续使用本服务即表示您同意受修订后政策约束。在适用法律允许的最大范围内，本隐私政策的修订权与最终解释权归 Pagewise（页边）运营方所有。',
      ],
    },
  ],
};

const TERMS_EN: AgreementDocument = {
  title: 'Pagewise Terms of Service',
  updatedAt: 'Last updated: December 2026',
  lead: 'Welcome to Pagewise, an AI-assisted study reader and note-taking service ("the Service"). Please read these Terms carefully before checking the agreement box, creating an account, or using the Service, especially the sections on disclaimers, acceptable use, and interpretation rights.',
  sections: [
    {
      heading: '1. Acceptance of Terms',
      paragraphs: [
        '1. By checking "I have read and agree to the Terms of Service and Privacy Policy", signing in, registering, or using the Service, you confirm that you have read, understood, and agreed to be bound by these Terms.',
        '2. If you are under 18 or lack full legal capacity, you may use the Service only with the consent and supervision of a parent or legal guardian.',
      ],
    },
    {
      heading: '2. Service Scope & AI Content Disclaimer',
      paragraphs: [
        '1. Pagewise provides PDF/PPTX reading, margin annotations, note synthesis, knowledge graphs, and AI-assisted Q&A and practice tools.',
        '2. AI-generated answers, formula checks, summaries, and quizzes are produced automatically and may contain inaccuracies or omissions. They are provided solely for study reference and do not constitute academic authority, exam guarantees, legal, medical, or other professional advice.',
        '3. You are solely responsible for verifying AI outputs and complying with your institution’s academic integrity policies.',
      ],
    },
    {
      heading: '3. Account & User Content Responsibility',
      paragraphs: [
        '1. You are responsible for safeguarding your credentials and for all activity under your account. Abuse, automated scraping, or unauthorized resale is prohibited.',
        '2. You represent that you have the lawful right to upload any PDF, PPTX, or other materials and that your content does not infringe third-party intellectual property, privacy, or other legal rights, nor violate applicable laws.',
        '3. You bear sole legal and financial responsibility for any claims, copyright notices, or disputes arising from your uploaded content or use of the Service. We may remove content or suspend/terminate accounts without prior notice when necessary.',
      ],
    },
    {
      heading: '4. Credits & Third-Party Services',
      paragraphs: [
        '1. Site credits, quotas, supported models, and pricing rules may be adjusted as upstream costs or operational needs change.',
        '2. Personal API keys, third-party model providers, OAuth sign-in providers (Google, GitHub, Microsoft, X, LINUX DO), and external sync tools (Notion, Obsidian) are operated independently by third parties. Pagewise is not responsible for their availability, billing, account actions, or data practices.',
      ],
    },
    {
      heading: '5. Changes, Interruptions & Limitation of Liability',
      paragraphs: [
        '1. The Service is provided "as is" and "as available". We may modify, suspend, or discontinue any feature, storage limit, or service tier at any time without liability.',
        '2. To the maximum extent permitted by applicable law, Pagewise shall not be liable for any direct, indirect, incidental, or consequential damages resulting from force majeure, network outages, cloud or upstream AI disruptions, maintenance, or data loss. Please keep local backups of important files and notes.',
      ],
    },
    {
      heading: '6. Intellectual Property, Updates & Final Interpretation',
      paragraphs: [
        '1. All software, UI design, trademarks, and original materials of Pagewise belong to the operator of Pagewise.',
        '2. We may update these Terms from time to time. Continued use of the Service after updates are posted constitutes acceptance of the revised Terms.',
        '3. To the fullest extent permitted by applicable law, the operator of Pagewise reserves the right to modify, update, and hold final interpretation of these Terms.',
      ],
    },
  ],
};

const PRIVACY_EN: AgreementDocument = {
  title: 'Pagewise Privacy Policy',
  updatedAt: 'Last updated: December 2026',
  lead: 'This Privacy Policy explains how Pagewise collects, uses, stores, and protects information when you sign in, read documents, sync study materials, and use AI study tools.',
  sections: [
    {
      heading: '1. Information We Collect',
      paragraphs: [
        '1. Account Information: Email address, display name, and essential OAuth identifiers required to authenticate and maintain your account.',
        '2. Study Materials & Notes: Uploaded PDF/PPTX files, highlights, discussions, notes, knowledge graphs, and review progress stored under your account.',
        '3. Operational & Security Logs: Essential request metadata, human verification status, and diagnostic logs used to keep the Service secure and reliable.',
      ],
    },
    {
      heading: '2. Use & Storage of Information',
      paragraphs: [
        '1. Your data is used solely to deliver reading, cloud sync, AI assistance, credit metering, and security protections. We do not sell your personal data to unrelated third parties.',
        '2. Documents and records are stored using cloud infrastructure, and personal API keys or encrypted backups are protected according to our security mechanisms.',
      ],
    },
    {
      heading: '3. Third-Party AI & Integrations',
      paragraphs: [
        '1. When you invoke AI Q&A, formula extraction, or note synthesis, selected text snippets, page context, or cropped images are transmitted to the selected model provider (site default or your configured personal API) to generate responses.',
        '2. Connected third-party login or sync providers process data according to their own privacy policies.',
      ],
    },
    {
      heading: '4. Data Control & Security Notice',
      paragraphs: [
        '1. You may delete uploaded documents, discussions, highlights, notes, or personal API profiles from within the app at any time.',
        '2. Please protect your login credentials and personal API keys. To the extent permitted by law, risks arising from user-side credential disclosure or third-party infrastructure failures are borne by the user.',
      ],
    },
    {
      heading: '5. Updates & Final Interpretation',
      paragraphs: [
        'We may update this Privacy Policy as the product evolves. Continued use of the Service signifies acceptance of the updated policy. To the fullest extent permitted by applicable law, the operator of Pagewise reserves the right to revise and interpret this Privacy Policy.',
      ],
    },
  ],
};

export function getAgreementDocument(kind: AgreementKind, locale: Locale): AgreementDocument {
  if (locale === 'en') return kind === 'terms' ? TERMS_EN : PRIVACY_EN;
  return kind === 'terms' ? TERMS_ZH : PRIVACY_ZH;
}
