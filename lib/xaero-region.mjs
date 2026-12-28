import {PNG} from 'pngjs';
import {decodeRegion} from '../public/xaero-region.js';

const palettes={
  grass_block:[0x62733c,0x788d49,0x394525],dirt:[0x79553e,0x8d6247,0x5b3d2e],
  stone:[0x7e828a,0x90949c,0x4a4e56],cobblestone:[0x74777d,0x878b91,0x4a4e56],
  gravel:[0x807f86,0x96959c,0x4e4f56],sand:[0xeae2bc,0xf4eccb,0xc3bea0],
  red_sand:[0xb76c45,0xcf8155,0x884b35],snow:[0xf2f5f9,0xf8fbfd,0x96a1b1],
  snow_block:[0xffffff,0xffffff,0xc2ced8],powder_snow:[0xffffff,0xffffff,0xcddcf0],
  ice:[0x9ed6e6,0xc4edf3,0x6ca4bd],water:[0x28475c,0x456777,0x1e394a],
  packed_ice:[0x82abe7,0x98c7fc,0x5c80af],podzol:[0x4c3515,0x644825,0x35250e],
  moss_block:[0x50672c,0x678136,0x33441b],dirt_path:[0x8d7644,0xad9357,0x624e2d],
  fern:[0x354a28,0x455e33,0x29341c],azalea_leaves:[0x506a2b,0x698538,0x384b20],
  white_concrete_powder:[0xe6f0f5,0xf4fcff,0x9ca7b5],mushroom_stem:[0xc0b5a2,0xe3d7bf,0x847b6f],
  lava:[0xffa33b,0xffd15c,0xd14a23],mycelium:[0x766c75,0x8c8190,0x423e46],
  sculk:[0x0c1e27,0x143645,0x071117],oak_leaves:[0x415e30,0x526f3a,0x24361c],
  birch_leaves:[0x40522e,0x496034,0x27341e],spruce_leaves:[0x2b4931,0x345637,0x1b2e20],
  dark_oak_leaves:[0x393e21,0x484e29,0x262a17],jungle_leaves:[0x3b6d31,0x4d8640,0x214722],
  acacia_leaves:[0x727e35,0x89984b,0x4d5421],mangrove_leaves:[0x4d7434,0x628f42,0x294b24],
  oak_log:[0x805d3f,0x936b48,0x553b2b],spruce_log:[0x664a32,0x7b5c3e,0x40301f],
  stripped_oak_log:[0xa8815e,0xb9916d,0x785838],planks:[0xa67d4e,0xbe9460,0x725337],
  glass:[0xb8d6d5,0xd4edeb,0x7ea9aa],iron_block:[0xc2c7c6,0xe4e6e3,0x858c8b],
  bricks:[0x9b5544,0xb86b56,0x67382e],terracotta:[0x985b4b,0xb87460,0x65372d],
  blackstone:[0x302c36,0x49434d,0x1d1a21],deepslate:[0x46464e,0x62616a,0x292a31],
  clay:[0x9da9a7,0xb8c2ba,0x6e7978],netherrack:[0x7f3838,0xa14b48,0x552728],
  end_stone:[0xe4df9c,0xf3ebae,0xaaa66e],basalt:[0x4e4c50,0x69676a,0x2c2b2e]
};
const named=(name)=>{
  const n=name.includes(':')?name.split(':').pop():name;
  if(Object.hasOwn(palettes,n))return palettes[n];
  if(n.startsWith('dead_')&&n.includes('coral'))return palettes.gravel;
  if(/planks|wooden|_stairs|_slab/.test(n)&&/oak|birch|spruce|acacia|wood|planks/.test(n))return palettes.planks;
  if(/deepslate|blackstone/.test(n))return palettes.deepslate;
  if(/andesite|granite|diorite/.test(n))return palettes.stone;
  if(/terracotta/.test(n))return palettes.terracotta;
  if(/water|kelp|seagrass|coral/.test(n))return palettes.water;
  if(/leaves|vine|moss|grass|fern|flower|sapling/.test(n))return palettes.grass_block;
  if(/log|wood|stem|hyphae/.test(n))return palettes.oak_log;
  if(/sand/.test(n))return palettes.sand;
  if(/stone|ore|ore_block|brick/.test(n))return palettes.stone;
  if(/snow|frost|^white_/.test(n))return palettes.snow;
  if(/glass|pane/.test(n))return palettes.glass;
  if(/dirt|mud|farmland|root/.test(n))return palettes.dirt;
  return [0x777b77,0x969b96,0x505450];
};
const grassColors=(name)=>{
  const n=(name||'').split(':').pop();
  if(/desert|badlands|savanna/.test(n))return [0x847c43,0x9a9254,0x554c2b];
  if(/meadow|birch/.test(n))return [0x4d693a,0x597d44,0x304724];
  if(/jungle|swamp|forest|taiga/.test(n))return [0x3d562d,0x4a6838,0x29351f];
  if(/snow|ice|frozen|cold|^grove/.test(n))return [0x927339,0xb19555,0x624b2a];
  return palettes.grass_block;
};
const water=[0x436478,0x3f6277,0x3b5f71,0x36596b,0x315568,0x2e5266,0x2c4d61,0x29485c,0x28475c,0x284459,0x284358,0x294358,0x294257,0x2a4257,0x294257,0x294156,0x2a4156];
export function regionPng(bytes){
  const r=decodeRegion(bytes);
  if(!r.count)return null;
  // Resolve names just once per palette. Do not add noise to flat ground:
  // identical terrain should compress well and remain stable between scans.
  const colors=r.blocks.map(named),grass=r.biomes.map(grassColors);
  const png=new PNG({width:512,height:512}),data=png.data;
  for(let i=0;i<r.base.length;i++){
    const id=r.top[i]||r.base[i];
    if(!id)continue;
    const dy=r.base[i-512]?r.height[i]-r.height[i-512]:0;
    const palette=id===1?grass[r.biome[i]]:colors[id];
    const c=id===2?water[Math.min(16,r.depth[i]>>1)]:palette[dy>0?1:dy<0?2:0];
    data.writeUInt32BE(c*256+255,i*4);
  }
  return PNG.sync.write(png,{deflateLevel:3,filterType:0});
}
export {decodeRegion};
