// Synthetic local-only smoke fixture. Never reads or calls an upstream POS.
import { PrismaClient } from '@prisma/client';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { CAPABILITIES, passwordHash } = require('../apps/api/dist/src/auth.js');
const location = new URL(process.env.DATABASE_URL || '');
if (process.env.NODE_ENV === 'production' || location.hostname !== '127.0.0.1' || location.port !== '55432' || location.pathname !== '/scm_dev')
  throw new Error('Only project-local scm_dev is allowed');
const stateFile = new URL('../.local/p4-demo.json', import.meta.url);
const db = new PrismaClient();
try {
  if (process.argv.includes('--cleanup')) {
    const state = JSON.parse(await readFile(stateFile,'utf8'));
    const tenant = await db.tenant.findUnique({where:{id:state.tenantId}});
    if (!tenant || tenant.name !== state.tenantName || !tenant.name.startsWith('P4 synthetic demo ')) throw new Error('Fixture identity mismatch');
    await db.$transaction(async tx => {
      const users=await tx.user.findMany({where:{tenantId:tenant.id},select:{id:true}});
      await tx.session.deleteMany({where:{userId:{in:users.map(u=>u.id)}}});
      for(const model of ['posMaterialReturn','posConsumption','posRefund','posLine','posOrder','posEvent','posBatch','posBom','posConnection','inventoryEntry','inventoryLayer','inventoryDocument','purchasePolicy','attachment','operation','auditEvent','masterRecord','grant','role','user','store'])
        await tx[model].deleteMany({where:{tenantId:tenant.id}});
      await tx.tenant.delete({where:{id:tenant.id}});
    });
    await unlink(stateFile);
    console.log('Deleted only the uniquely identified P4 synthetic fixture tenant.');
  } else {
    let exists=false;try{await readFile(stateFile);exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}
    if(exists)throw new Error('A P4 fixture already exists. Use --cleanup first.');
    const tenant=await db.tenant.create({data:{name:'P4 synthetic demo '+randomUUID()}});
    const state={tenantId:tenant.id,tenantName:tenant.name,email:'p4-'+randomUUID()+'@test.local',password:randomBytes(20).toString('base64url')};
    await writeFile(stateFile,JSON.stringify(state,null,2));
    const user=await db.user.create({data:{tenantId:tenant.id,name:'P4 合成验收账号',email:state.email,passwordHash:passwordHash(state.password)}});
    const store=await db.store.create({data:{tenantId:tenant.id,name:'P4 合成验收门店',currency:'USD',timeZone:'Asia/Shanghai'}});
    const role=await db.role.create({data:{tenantId:tenant.id,name:'合成验收',capabilities:[...CAPABILITIES]}});
    await db.grant.create({data:{tenantId:tenant.id,storeId:store.id,userId:user.id,roleId:role.id}});
    let cookie='',csrf='';
    const origin=process.env.APP_ORIGIN||'http://127.0.0.1:5173';
    async function send(path,body){
      const res=await fetch('http://127.0.0.1:3001/api/v1'+path,{method:'POST',headers:{cookie,origin,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'content-type':'application/json'},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw new Error(JSON.stringify(data));
      if(path==='/session/login'){cookie=res.headers.get('set-cookie').split(';')[0];csrf=data.csrfToken;}
      return data;
    }
    await send('/session/login',{email:state.email,password:state.password});
    const root='/stores/'+store.id, pos=root+'/pos';
    const master=(kind,input)=>send(root+'/master/'+kind,input);
    const unit=await master('units',{code:'kg',name:'千克',symbol:'kg'});
    const category=await master('categories',{code:'food',name:'验收原料',freightMethod:'amount'});
    const warehouse=await master('warehouses',{code:'kitchen',name:'验收厨房仓'});
    const item=await master('items',{code:'material',name:'合成原料',unitId:unit.id,categoryId:category.id});
    await send(root+'/purchases/policy',{expectedVersion:0,taxInCost:false,rounding:'HALF_UP'});
    // Metadata-only synthetic evidence: no production attachment or customer document.
    const evidence=await db.attachment.create({data:{tenantId:tenant.id,storeId:store.id,actorId:user.id,originalName:'合成凭据（仅测试元数据）',storageKey:randomUUID(),mimeType:'text/plain',size:0,sha256:'0'.repeat(64)}});
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:store.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const opening=await send(root+'/inventory',{kind:'OPENING',warehouseId:warehouse.id,businessDate:today,reason:'P4 synthetic fixture',attachmentId:evidence.id,businessConfirmation:'仅合成样例',financeConfirmation:'仅合成样例',lines:[{itemId:item.id,quantity:'10',amount:'50'}]});
    await send(root+'/inventory/'+opening.id+'/approve',{expectedVersion:opening.version});
    const connection=await send(pos+'/connections',{code:'synthetic',externalStoreId:'synthetic-store'});
    await send(pos+'/boms',{connectionId:connection.id,menuKey:'demo-dish-standard',name:'合成标准菜品',expectedRevision:0,components:[{warehouseId:warehouse.id,itemId:item.id,quantity:'1.5'}]});
    const batch=await send(pos+'/connections/'+connection.id+'/batches',{sourceBatchId:'demo-first-page',expectedCursor:null,nextCursor:'page-1',events:[{eventId:'demo-sale-v1',payload:{contract:'scm-pos-v1',externalStoreId:'synthetic-store',orderId:'demo-sale-001',sourceVersion:1,sourceUpdatedAt:new Date().toISOString(),businessDate:today,currency:'USD',status:'COMPLETED',lines:[{lineId:'line-001',menuKey:'demo-dish-standard',quantity:'2',preparedQuantity:'2',gross:'40',discount:'4',refund:'0',tax:'3',tip:'2'}]}}]});
    Object.assign(state,{storeId:store.id,orderId:batch.events[0].orderId,expected:{before:'毛利数据未完整',after:{netRevenue:'36',recordedCost:'15',grossProfit:'21',stock:'7'}}});
    await writeFile(stateFile,JSON.stringify(state,null,2));
    console.log(JSON.stringify({message:'Synthetic fixture ready; credentials saved only in .local/p4-demo.json',email:state.email,orderId:state.orderId,expected:state.expected},null,2));
  }
} finally {await db.$disconnect();}
