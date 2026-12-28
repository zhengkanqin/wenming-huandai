import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {fixture} from './test-service.mjs';

// Simulate the first visit after provisioning. Only modify the disposable
// test database, leaving the demo channels and players available for UI tests.
export async function emptyAtlasFixture(){
  const seed=await fixture();
  await seed.close();
  const db=new DatabaseSync(join(seed.dir,'pocket.sqlite'));
  try{
    db.exec(`
      DELETE FROM records WHERE kind IN ('map','map_cache');
      UPDATE records SET json=json_set(json,'$.config.mapId','')
        WHERE kind='module' AND json_extract(json,'$.type')='map';
    `);
  }finally{db.close();}
  return fixture({baseDir:seed.dir});
}
