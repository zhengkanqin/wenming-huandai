import {get,put,check,audit,administrator} from './core.mjs';
import {placeableModels} from '../public/module-defs.js';

const key='module-policy';
export const disabledModules=()=>get('meta',key)?.disabled||[];

// Apply one switch at a time. Two administrators' tabs must not overwrite
// unrelated changes by posting a stale copy of the entire list.
export function setModulePolicy(user,data){
  check(user===administrator,'需要超级管理员权限',403);
  const {type,disabled}=data||{};
  check(typeof type==='string'&&Object.hasOwn(placeableModels,type),'模块类型无效');
  check(typeof disabled==='boolean','请指定是否禁用新增');
  const types=new Set(disabledModules());
  if(types.has(type)!==disabled){
    if(disabled)types.add(type);else types.delete(type);
    put('meta',{id:key,disabled:[...types]});
    audit(user,disabled?'禁用新增模块':'恢复新增模块',placeableModels[type].name,administrator);
  }
  return {disabledModules:[...types]};
}

export function checkModuleAddition(type,disabled){
  check(!disabled.includes(type),'已禁止新增「'+placeableModels[type]?.name+'」',403);
}
