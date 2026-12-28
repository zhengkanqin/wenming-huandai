// A fresh instance has no hosts, game data, or test users.
export const roles=Object.freeze({});
export const demoAdmin=null;
export const seedGatewayIds=()=>[];
export const seedBinding=id=>id;
export const defaultXaeroRoot='xaero/world-map';
export function demo(){}
export function seedData({live,transaction,put}){
  const now=Date.now();
  transaction(()=>{
    put('meta',{id:'system',version:'0.4.0',name:'文明环带',server:'文明环带',demo:!live,protocol:3,createdAt:now});
    put('meta',{id:'boards-v1',at:now});
  });
}
