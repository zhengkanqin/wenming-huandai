import {all,check,digest,get,put,remove,spaceAccess,transaction} from './core.mjs';

// Keep image data out of the space records read by permissions, boards and
// every subscriber's periodic snapshot. The owner of the blob is the space.
const inline=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;
export function storeCover(id,value){
  check(typeof value==='string'&&value.length<=420000,'频道封面无效');
  if(!value){remove('channel_cover',id);return '';}
  const match=inline.exec(value);
  check(match,'频道封面无效');
  const [,format,body]=match;
  const url='/api/channel-covers/'+id+'/'+digest(body).slice(0,24)+'.'+format;
  put('channel_cover',{id,url,format,body});
  return url;
}

export function initChannelCovers(){
  const rows=all('channel_space').filter(s=>typeof s.cover==='string'&&inline.test(s.cover));
  if(!rows.length)return;
  transaction(()=>{
    for(const row of rows){
      row.cover=storeCover(row.id,row.cover);
      put('channel_space',row);
    }
  });
}

export function serveChannelCover(req,res,user,id,path){
  const space=get('channel_space',id);
  check(space?.cover===path&&spaceAccess(space,user),'频道封面不存在',404);
  const etag='"'+path.split('/').at(-1)+'"';
  const headers={'Cache-Control':'private, no-cache','Vary':'Cookie','ETag':etag};
  if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
  const image=get('channel_cover',id);
  check(image?.url===path,'频道封面不存在',404);
  const buffer=Buffer.from(image.body,'base64');
  res.writeHead(200,{...headers,'Content-Type':'image/'+image.format,'Content-Length':buffer.length});
  res.end(buffer);
}
