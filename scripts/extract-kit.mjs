// Research helper: rerunning overwrites local accessibility/resource patches. See docs/COMPONENTS.md.
// Extract only source literals from the published documentation; never execute the bundle.
import {parse} from 'acorn';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const repoRoot=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source=readFileSync(resolve(repoRoot,'.research/kit-components.js'),'utf8');
const ast=parse(source,{ecmaVersion:'latest'});
const literals=new Map();
function walk(node, fn){if(!node||typeof node!=='object')return;fn(node);for(const [k,v] of Object.entries(node)){if(k==='start'||k==='end')continue;if(Array.isArray(v))v.forEach(n=>walk(n,fn));else if(v&&typeof v==='object')walk(v,fn);}}
walk(ast,node=>{if(node.type==='Property'&&node.value?.type==='FunctionExpression'){const id=Number(node.key.value);if(!id)return;walk(node.value,b=>{if(b.type==='AssignmentExpression'&&b.left?.property?.name==='Z'){const r=b.right;if(r.type==='TemplateLiteral'&&!r.expressions.length)literals.set(id,r.quasis.map(x=>x.value.cooked).join(''));if(r.type==='Literal'&&typeof r.value==='string')literals.set(id,r.value);}});}});
const components=['button','modal','input','inputnumber','select','select-filter','searchinput','splitter','tag','alert','empty','datepicker','text','tooltip'];
const manifest=[];
for(const name of components){const m=source.match(new RegExp('id:"'+name+'-demo-[^"]+".*?dependencies:(.*?)entry:','s'));if(!m){console.log('skip',name);continue;}
 const deps=[...m[1].matchAll(/"([^"]+)":\{type:"FILE",value:n\((\d+)\).Z\}/g)];
 for(const [,file,id]of deps){if(file==='index.tsx')continue;const text=literals.get(Number(id));if(text===undefined)throw Error('missing '+id);
 let target=file==='../index.tsx'?`apps/web/src/vendor/cc-fe-kit/components/${name}/index.tsx`:file.startsWith('./')?`apps/web/src/vendor/cc-fe-kit/components/${name}/${file.slice(2)}`:null;
 if(!target)continue;
 mkdirSync(dirname(resolve(repoRoot,target)),{recursive:true});writeFileSync(resolve(repoRoot,target),text);manifest.push({component:name,file:target,module:Number(id)});
 }
}
mkdirSync(resolve(repoRoot,'docs'),{recursive:true});writeFileSync(resolve(repoRoot,'docs/kit-source-manifest.json'),JSON.stringify({source:'https://cc-fe-kit-doc.menusifudev.com/meta__components.63fab616.async.js',captured:'2026-12-01',files:manifest},null,2));
console.log('Extracted',manifest.length,'published source files');
