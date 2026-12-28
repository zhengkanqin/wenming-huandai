// AFN identifies players by UUID. Names and web avatars are never an avatar ID.
export const gameUUIDPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const gameIdPattern=/^[A-Za-z0-9_]{3,16}$/;
export const itemAvatar=value=>typeof value==='string'&&/^item:[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
export const senderMode=config=>config.senderMode||(config.senderName||config.senderAvatar?'fixed':'current');

// A fixed "self" belongs to the editor who selected it, even when someone
// else uses the module. Resolve the UUID afresh, so admin changes take effect.
export function dialoguePayload(config,user,lookup,message){
  const fixed=senderMode(config)==='fixed';
  const item=fixed&&itemAvatar(config.senderAvatar);
  const profile=item?null:lookup(fixed?config.senderOwner:user);
  const name=fixed?config.senderName:profile?.gameId||profile?.name||user;
  const avatar=item?config.senderAvatar:gameUUIDPattern.test(profile?.gameUUID)?'player:'+profile.gameUUID.toLowerCase():'';
  return JSON.stringify({name,message:message.trim(),...(avatar?{avatar}:{})});
}
