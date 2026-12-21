import { fixtures, profile } from './engine.mjs';
import pg from 'pg';
const {Pool}=pg;
export const sources = Object.freeze({
 ndia:'https://ndis.gov.au/providers/home-and-living-providers/specialist-disability-accommodation-sda-tools/specialist-disability-accommodation-sda-design-standards',
 tfnsw:'https://opendata.transport.nsw.gov.au/data/dataset/interchange-facilities-data'
});
let pool;
export async function dataset(){
 if(process.env.HOUSING_DATA_MODE!=='neon') return {properties:fixtures,profile};
 if(!process.env.DATABASE_URL) throw Error('Missing database configuration');
 pool ??= new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000,statement_timeout:5000});
 const {rows}=await pool.query('SELECT record FROM housing_poc.property WHERE synthetic=true ORDER BY id LIMIT 100');
 const p=await pool.query("SELECT constraints FROM housing_poc.profile WHERE id='DEMO' AND synthetic=true");
 if(!p.rows[0]) throw Error('No synthetic demo profile');
 return {properties:rows.map(r=>r.record),profile:p.rows[0].constraints};
}
async function request(url,headers,body){
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!res.ok) throw Error('Public evidence provider returned '+res.status);
 return res.json();
}
function enabled(key){
 if(process.env.ALLOW_PUBLIC_EVIDENCE!=='1'||!process.env[key]) throw Error('Public evidence access not configured');
}
export async function discover(){
 enabled('EXA_API_KEY');
 const data=await request('https://api.exa.ai/search',{'x-api-key':process.env.EXA_API_KEY},{query:'NDIS SDA design standards and Transport for NSW interchange accessibility dataset official documentation',numResults:5,includeDomains:['ndis.gov.au','opendata.transport.nsw.gov.au']});
 return (data.results??[]).filter(r=>{try{return ['ndis.gov.au','www.ndis.gov.au','opendata.transport.nsw.gov.au'].includes(new URL(r.url).hostname)}catch{return false}}).map(r=>({title:r.title,url:r.url,untrusted:true}));
}
export async function inspect(id){
 if(!Object.hasOwn(sources,id)) throw Error('Unsupported evidence ID');
 enabled('FIRECRAWL_API_KEY');
 const data=await request('https://api.firecrawl.dev/v2/scrape',{Authorization:'Bearer '+process.env.FIRECRAWL_API_KEY},{url:sources[id],formats:['markdown'],onlyMainContent:true});
 return {url:sources[id],excerpt:String(data.data?.markdown??'').slice(0,3000),untrusted:true,metadataOnly:true};
}
