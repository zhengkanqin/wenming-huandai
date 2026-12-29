import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const year='max-age=31536000, immutable';
export const privateImage='private, '+year;
const publicImage='public, '+year;
const media=/\.(?:svg|png|woff2)$/;
const reference=/(\b(?:src|href)=["']\/?|\burl\(\s*["']?\/?)([\w-]+\.(?:svg|png|woff2))(?=["')])/g;

// Call only after access and existence checks. A validator is not permission.
export function notModified(req,res,headers){
  const condition=req.headers['if-none-match'];
  if(!condition||!condition.split(',').some(v=>v.trim()==='*'||v.trim().replace(/^W\//,'')===headers.ETag))return false;
  res.writeHead(304,headers);res.end();return true;
}

// Releases have immutable public directories. Development reads changes in
// place. Hash the final HTML and CSS so editing just one SVG also changes
// the validators of the documents which reference it.
export function staticAssets(dir,production){
  const files=new Map();
  async function read(file){
    if(files.has(file))return files.get(file);
    let body=await readFile(join(dir,file)).catch(()=>null);
    if(!body)return null;
    if(/\.(?:html|css)$/.test(file)){
      const source=body.toString('utf8');
      const names=new Set(Array.from(source.matchAll(reference),m=>m[2]));
      if(names.size){
        const refs=new Map(await Promise.all([...names].map(async name=>[name,await read(name)])));
        body=Buffer.from(source.replace(reference,(value,_,name)=>{
          const asset=refs.get(name);
          return asset?value+'?v='+asset.version:value;
        }));
      }
    }
    const version=createHash('sha256').update(body).digest('hex').slice(0,24);
    const asset={body,version};
    if(production)files.set(file,asset);
    return asset;
  }
  return async (file,search)=>{
    const asset=await read(file);
    if(!asset)return null;
    const hashed=media.test(file)&&search==='?v='+asset.version;
    return {body:asset.body,headers:{'Cache-Control':hashed?publicImage:'no-cache',ETag:'"'+asset.version+'"'}};
  };
}
