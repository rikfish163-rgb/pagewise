import { env } from 'cloudflare:workers';
import {redirect} from 'next/navigation';
import LandingPage from '@/components/LandingPage';
import Workspace from '@/components/Workspace';
import { siteProviderNameFromBaseUrl } from '@/lib/tutor-models';
import {getSiteAccount} from './site-account';

export const dynamic='force-dynamic';

export default async function Home({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const account=await getSiteAccount();
  if(!account){
    const query=await searchParams;
    const params=new URLSearchParams();
    for(const key of ['document','discussion','thread','page','highlight']){
      const value=query[key];
      if(typeof value==='string'&&value.length<=100)params.set(key,value);
    }
    if(params.size){
      redirect('/login?return_to='+encodeURIComponent('/?'+params+'#reader'));
    }
    return <LandingPage/>;
  }
  const bindings = env as Cloudflare.Env;
  const siteProviderName = siteProviderNameFromBaseUrl(bindings.OPENAI_BASE_URL);
  const defaultSiteModel = bindings.SITE_DEFAULT_MODEL?.trim() || undefined;
  return <Workspace showAdmin={account.admin} accountKey={account.userId}
    siteProviderName={siteProviderName} defaultSiteModel={defaultSiteModel}/>;
}
