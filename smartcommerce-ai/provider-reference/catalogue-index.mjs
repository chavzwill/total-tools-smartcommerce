// Standalone POS-side reference, Node 22+. No network or production database changes.
// Input must already be a merchant-approved public projection, not an employee export.
import {validateModelReference,exactModelKey} from "../src/lib/modelReference.mjs";
import { DatabaseSync } from "node:sqlite";
import { createHmac,randomBytes,timingSafeEqual } from "node:crypto";

const keys=["id","sku","name","active","online_available","category_id","brand_name","model_number","manufacturer_part_number","description","image_path","price","tax_rate","is_rental","is_service","rentable","repairable","branch_id","branch_stock_qty","branch_min_stock","barcode","equipment_family","model_variant","compatible_models","assembly","parent_part_number","diagram_reference","equipment_kind"];
const validText=(v,n=200)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
const norm=v=>String(v??"").toLowerCase();
const fitmentNorm=v=>String(v??"").trim().toLowerCase().replace(/\s+/g," ");
const field=v=>validText(v)&&!v.includes("::");
const modelKey=(b,f,m,v="")=>field(b)&&field(f)&&field(m)&&(v===""||field(v))?[b,f,m,v].map(fitmentNorm).join("::"):undefined;
const validModelKey=k=>typeof k==="string"&&k.length<=806&&k.split("::").length===4&&modelKey(...k.split("::"))===k;
const compatible=v=>typeof v==="string"?v.split(/[,;|\n]+/).map(x=>x.trim()).filter(Boolean):[];
const projection=row=>Object.fromEntries(keys.filter(k=>row[k]!==undefined&&row[k]!==null&&["string","number","boolean"].includes(typeof row[k])).map(k=>[k,row[k]]));
const canonical=x=>JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))));
export function createCatalogueIndex({businessAccountId,providerId,filename=":memory:",cursorKey=randomBytes(32)}){
  if(!validText(businessAccountId)||!validText(providerId)||!Buffer.isBuffer(cursorKey)||cursorKey.length<32)throw new Error("INVALID_INDEX_CONTEXT");
  const db=new DatabaseSync(filename);
  db.exec(`CREATE TABLE IF NOT EXISTS catalogue_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1),business TEXT NOT NULL, provider TEXT NOT NULL,revision TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS catalogue_revisions (revision TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS equipment_publication_audit (revision TEXT PRIMARY KEY, source_revision TEXT NOT NULL, approval_revision TEXT NOT NULL, coverage TEXT NOT NULL);
    INSERT OR IGNORE INTO catalogue_revisions SELECT revision FROM catalogue_meta;
    CREATE TABLE IF NOT EXISTS catalogue_rows (row_id INTEGER PRIMARY KEY,branch TEXT NOT NULL,id TEXT NOT NULL,sku TEXT NOT NULL,name_key TEXT NOT NULL,category TEXT NOT NULL,brand TEXT NOT NULL,barcode TEXT NOT NULL,rentable INTEGER NOT NULL,payload TEXT NOT NULL, UNIQUE(branch,id));
    CREATE INDEX IF NOT EXISTS catalogue_browse ON catalogue_rows(branch,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_category ON catalogue_rows(branch,category,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_brand ON catalogue_rows(branch,brand,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_sku ON catalogue_rows(branch,sku);
    CREATE INDEX IF NOT EXISTS catalogue_barcode ON catalogue_rows(branch,barcode);
    CREATE TABLE IF NOT EXISTS equipment_rows(row_id INTEGER PRIMARY KEY,kind TEXT NOT NULL,branch TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS equipment_kind ON equipment_rows(branch,kind,row_id);
    CREATE TABLE IF NOT EXISTS equipment_reference_models (model_key TEXT PRIMARY KEY,summary TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS equipment_reference_fts USING fts5(identity,components,tokenize='unicode61');
    CREATE TABLE IF NOT EXISTS equipment_models(model_key TEXT NOT NULL,row_id INTEGER NOT NULL,PRIMARY KEY(model_key,row_id));
    CREATE INDEX IF NOT EXISTS equipment_model_root ON equipment_models(row_id,model_key);
    CREATE TABLE IF NOT EXISTS equipment_oem(brand_key TEXT NOT NULL,oem_key TEXT NOT NULL,row_id INTEGER NOT NULL,PRIMARY KEY(brand_key,oem_key,row_id));
    CREATE VIRTUAL TABLE IF NOT EXISTS catalogue_fts USING fts5(name,sku,model,description,brand,part,tokenize='unicode61');`);
  const existing=db.prepare("SELECT * FROM catalogue_meta WHERE singleton=1").get();
  if(existing&&(existing.business!==businessAccountId||existing.provider!==providerId)){db.close();throw new Error("INDEX_TENANT_MISMATCH");}
  const insert=db.prepare("INSERT INTO catalogue_rows(branch,id,sku,name_key,category,brand,barcode,rentable,payload) VALUES(?,?,?,?,?,?,?,?,?)");
  const fts=db.prepare("INSERT INTO catalogue_fts(rowid,name,sku,model,description,brand,part) VALUES(?,?,?,?,?,?,?)");
  const equipmentInsert=db.prepare("INSERT INTO equipment_rows VALUES(?,?,?)");
  const modelInsert=db.prepare("INSERT INTO equipment_models VALUES(?,?)");
  const oemInsert=db.prepare("INSERT INTO equipment_oem VALUES(?,?,?)");
  const sign=payload=>createHmac("sha256",cursorKey).update(payload).digest("base64url");
  const encode=value=>{const payload=Buffer.from(JSON.stringify(value)).toString("base64url");return payload+"."+sign(payload);};
  function decode(value){
    if(!validText(value,512))throw new Error("INVALID_CURSOR");
    const [p,s,...rest]=value.split(".");
    const expected=Buffer.from(sign(p||"")),actual=Buffer.from(s||"");
    if(rest.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new Error("INVALID_CURSOR");
    return JSON.parse(Buffer.from(p,"base64url").toString());
  }
  function publish(rows,revision,references=[],audit){
    if(!validText(revision,100)||!/^[A-Za-z0-9._~=-]+$/.test(revision))throw new Error("INVALID_REVISION");
    db.exec("BEGIN IMMEDIATE");
    try{
      const prior=db.prepare("SELECT revision FROM catalogue_revisions WHERE revision=?").get(revision);
      if(prior)throw new Error("REVISION_REUSE");
      db.prepare("INSERT INTO catalogue_revisions VALUES(?)").run(revision);
      db.exec("DELETE FROM catalogue_rows; DELETE FROM catalogue_fts; DELETE FROM equipment_rows; DELETE FROM equipment_models; DELETE FROM equipment_oem; DELETE FROM equipment_reference_models; DELETE FROM equipment_reference_fts;");
      let count=0;
      for(const source of rows){
        // Unpublished records are not indexed or served; malformed published rows abort the revision.
        if(![1,true].includes(source.active)||![1,true].includes(source.online_available))continue;
        if(!validText(source.id)||!validText(source.sku)||!validText(source.name,500)||source.branch_id!==undefined&&!validText(source.branch_id))throw new Error("INVALID_PRODUCT_PROJECTION");
        const row=projection(source);
        const inserted=insert.run(row.branch_id||"",row.id,row.sku,norm(row.name),String(row.category_id||""),String(row.brand_name||""),String(row.barcode||""),[true,1].includes(row.rentable)||[true,1].includes(row.is_rental)?1:0,JSON.stringify(row));
        fts.run(inserted.lastInsertRowid,row.name,row.sku,[row.model_number,row.compatible_models].filter(Boolean).join(" "),[row.description,row.equipment_family].filter(Boolean).join(" "),String(row.brand_name||""),String(row.manufacturer_part_number||""));
        // Merchant must explicitly classify equipment; ordinary products with model numbers are not machines.
        const kind=row.equipment_kind;
        if(kind!==undefined&&!["machine","part"].includes(kind))throw new Error("INVALID_EQUIPMENT_KIND");
        if(kind==="machine"&&(row.manufacturer_part_number||row.compatible_models||[true,1].includes(row.is_service)))throw new Error("CONFLICTING_EQUIPMENT_KIND");
        if(kind)equipmentInsert.run(inserted.lastInsertRowid,kind,row.branch_id||"");
        if(!row.branch_id){
          if(field(row.brand_name)&&field(row.manufacturer_part_number))oemInsert.run(fitmentNorm(row.brand_name),fitmentNorm(row.manufacturer_part_number),inserted.lastInsertRowid);
          const models=kind==="machine"?[row.model_number]:kind==="part"&&field(row.manufacturer_part_number)?compatible(row.compatible_models):[];
          if(models.length>100)throw new Error("TOO_MANY_MODEL_RELATIONSHIPS");
          for(const key of new Set(models.map(m=>modelKey(row.brand_name,row.equipment_family,m,row.model_variant??"")).filter(Boolean)))modelInsert.run(key,inserted.lastInsertRowid);
        }
        count++;
      }
      // Validate and publish the independent technical graph in the same transaction.
      const insertReference=db.prepare("INSERT INTO equipment_reference_models VALUES(?,?,?)");
      const insertReferenceFTS=db.prepare("INSERT INTO equipment_reference_fts(rowid,identity,components) VALUES(?,?,?)");
      for(const reference of references){
        const approved=validateModelReference(reference);
        if(!approved)throw new Error("INVALID_MODEL_REFERENCE");
        const key=exactModelKey(approved.brand,approved.equipmentType,approved.model,approved.variant);
        const summary={modelKey:key,brand:approved.brand,equipmentType:approved.equipmentType,model:approved.model,...(approved.variant?{variant:approved.variant}:{}),componentCount:approved.parts.length,diagramAvailable:Boolean(approved.diagram),...(approved.diagram?.assembledImage?{assembledImage:approved.diagram.assembledImage}:{})};
        const row=insertReference.run(key,JSON.stringify(summary),JSON.stringify(approved));
        insertReferenceFTS.run(row.lastInsertRowid,[approved.brand,approved.equipmentType,approved.model,approved.variant].filter(Boolean).join(" "),approved.parts.map(p=>p.partNumber+" "+p.name).join(" "));
      }
      if(audit!==undefined){
        if(!audit||audit.businessAccountId!==businessAccountId||audit.providerId!==providerId||!validText(audit.sourceRevision,100)||!validText(audit.approvalRevision,100)||!audit.coverage||typeof audit.coverage!=="object"||Array.isArray(audit.coverage)||Object.entries(audit.coverage).some(([key,v])=>!validText(key,80)||!Number.isSafeInteger(v)||v<0))throw Error("INVALID_PUBLICATION_AUDIT");
        db.prepare("INSERT INTO equipment_publication_audit VALUES(?,?,?,?)").run(revision,audit.sourceRevision,audit.approvalRevision,JSON.stringify(audit.coverage));
      }
      db.prepare("INSERT INTO catalogue_meta VALUES(1,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision").run(businessAccountId,providerId,revision);
      db.exec("COMMIT");return count;
    }catch(error){db.exec("ROLLBACK");throw error;}
  }
  function search(scope){
    const allowed=new Set(["businessAccountId","providerId","pageSize","search","categoryId","brand","branchId","sku","barcode","rentable","sort","cursor","snapshotRevision","equipmentKind"]);
    if(!scope||Object.keys(scope).some(k=>!allowed.has(k))||scope.businessAccountId!==businessAccountId||scope.providerId!==providerId||!Number.isInteger(scope.pageSize)||scope.pageSize<1||scope.pageSize>48||!["best","name"].includes(scope.sort)||["categoryId","brand","branchId","sku","barcode"].some(k=>scope[k]!==undefined&&!validText(scope[k]))||scope.search!==undefined&&!validText(scope.search,300)||scope.rentable!==undefined&&scope.rentable!==true||scope.equipmentKind!==undefined&&!["machine","part"].includes(scope.equipmentKind)||Boolean(scope.cursor)!==Boolean(scope.snapshotRevision))throw new Error("INVALID_QUERY");
    // A read transaction pins metadata and rows to the same published revision.
    db.exec("BEGIN");
    try{
      const meta=db.prepare("SELECT revision FROM catalogue_meta WHERE singleton=1").get();
      if(!meta||scope.snapshotRevision&&scope.snapshotRevision!==meta.revision)throw new Error("REVISION_CHANGED");
      const {cursor,snapshotRevision,...base}=scope;
      const queryKey=createHmac("sha256",cursorKey).update(canonical(base)).digest("base64url");
      const after=cursor?decode(cursor):undefined;
      if(after&&(after.queryKey!==queryKey||after.revision!==meta.revision||!Number.isSafeInteger(after.rowId)||after.rowId<1||!Number.isInteger(after.rank)))throw new Error("CURSOR_SCOPE_MISMATCH");
      const boundary=after?db.prepare("SELECT id,name_key FROM catalogue_rows WHERE row_id=? AND branch=?").get(after.rowId,scope.branchId||""):undefined;
      if(after&&!boundary)throw new Error("CURSOR_BOUNDARY_MISSING");
      const where=["r.branch=?"],params=[scope.branchId||""];
      for(const [key,col] of [["categoryId","category"],["brand","brand"],["sku","sku"],["barcode","barcode"]])if(scope[key]){where.push("r."+col+"=?");params.push(scope[key]);}
      if(scope.rentable)where.push("r.rentable=1");
      const terms=(scope.search||"").match(/[\p{L}\p{N}]+/gu)||[];
      if(scope.search&&(!terms.length||terms.length>24))throw new Error("INVALID_SEARCH");
      const equipmentJoin=scope.equipmentKind?"JOIN equipment_rows eq ON eq.row_id=r.row_id":"";
      if(scope.equipmentKind){where.push("eq.branch=?","eq.kind=?");params.push(scope.branchId||"",scope.equipmentKind);}
      const ftsWhere=terms.length?"JOIN catalogue_fts ON r.row_id=catalogue_fts.rowid":"";
      if(terms.length){where.push("catalogue_fts MATCH ?");params.push(terms.map(term=>'"'+term.replaceAll('"','""')+'"*').join(" AND "));}
      const rank=scope.sort==="best"&&scope.search?"CASE WHEN lower(r.sku)=? THEN 0 WHEN r.name_key=? THEN 1 ELSE 2 END":"0";
      const rankParams=rank==="0"?[]:[norm(scope.search),norm(scope.search)];
      const continuation=after?"WHERE (rank,name_key,id)>(?,?,?)":"";
      const sql=`WITH matches AS (SELECT r.row_id,r.id,r.name_key,r.payload,${rank} AS rank FROM catalogue_rows r ${equipmentJoin} ${ftsWhere} WHERE ${where.join(" AND ")}) SELECT * FROM matches ${continuation} ORDER BY rank,name_key,id LIMIT ?`;
      const rows=db.prepare(sql).all(...rankParams,...params,...(after?[after.rank,boundary.name_key,boundary.id]:[]),scope.pageSize+1);
      const hasNextPage=rows.length>scope.pageSize;
      const shown=rows.slice(0,scope.pageSize),last=shown.at(-1);
      const nextCursor=hasNextPage?encode({queryKey,revision:meta.revision,rank:last.rank,rowId:last.row_id}):undefined;
      // A compact signed row boundary avoids long names inflating continuation URLs.
      if(nextCursor&&nextCursor.length>512)throw new Error("CURSOR_TOO_LARGE");
      db.exec("COMMIT");
      return {schemaVersion:1,scope,snapshotRevision:meta.revision,items:shown.map(row=>JSON.parse(row.payload)),hasNextPage,...(nextCursor?{nextCursor}:{})};
    }catch(error){db.exec("ROLLBACK");throw error;}
  }
  function fitment(scope){
    if(!scope||Object.keys(scope).length!==3||scope.businessAccountId!==businessAccountId||scope.providerId!==providerId||Boolean(scope.fitmentProductId)===Boolean(scope.fitmentModelKey)||scope.fitmentProductId!==undefined&&!validText(scope.fitmentProductId)||scope.fitmentModelKey!==undefined&&!validModelKey(scope.fitmentModelKey))throw new Error("INVALID_FITMENT_SCOPE");
    db.exec("BEGIN");
    try{
      const meta=db.prepare("SELECT revision FROM catalogue_meta WHERE singleton=1").get();
      if(!meta)throw new Error("INDEX_NOT_PUBLISHED");
      let key=scope.fitmentModelKey??null,root;
      if(scope.fitmentProductId){
        root=db.prepare("SELECT r.row_id,r.payload FROM catalogue_rows r JOIN equipment_rows e ON e.row_id=r.row_id WHERE r.branch='' AND r.id=? AND e.kind='machine'").get(scope.fitmentProductId);
        if(!root)throw new Error("MACHINE_NOT_FOUND");
        key=db.prepare("SELECT model_key FROM equipment_models WHERE row_id=?").get(root.row_id)?.model_key??null;
      }
      const rows=key?db.prepare("SELECT r.payload FROM equipment_models m JOIN catalogue_rows r ON r.row_id=m.row_id WHERE m.model_key=? ORDER BY m.row_id LIMIT 513").all(key):[root];
      if(rows.length>512)throw new Error("FITMENT_SCOPE_TOO_LARGE");
      const items=rows.map(r=>JSON.parse(r.payload));
      const claims=new Map();
      const count=db.prepare("SELECT count(*) AS n FROM equipment_oem WHERE brand_key=? AND oem_key=?");
      for(const p of items)if(p.equipment_kind==="part"){
        const b=fitmentNorm(p.brand_name),o=fitmentNorm(p.manufacturer_part_number),k=b+"::"+o;
        if(!claims.has(k))claims.set(k,{brand:b,partNumber:o,count:count.get(b,o).n});
      }
      const tech=key?db.prepare("SELECT payload FROM equipment_reference_models WHERE model_key=?").get(key):undefined;
      db.exec("COMMIT");
      return {schemaVersion:1,scope,snapshotRevision:meta.revision,complete:true,modelKey:key,items,oemClaims:[...claims.values()],...(tech?{referenceModel:JSON.parse(tech.payload)}:{})};
    }catch(error){db.exec("ROLLBACK");throw error;}
  }
  function models(scope){
    const allowed=new Set(["businessAccountId","providerId","pageSize","search","cursor","snapshotRevision"]);
    if(!scope||Object.keys(scope).some(k=>!allowed.has(k))||scope.businessAccountId!==businessAccountId||scope.providerId!==providerId||!Number.isInteger(scope.pageSize)||scope.pageSize<1||scope.pageSize>48||scope.search!==undefined&&!validText(scope.search,300)||Boolean(scope.cursor)!==Boolean(scope.snapshotRevision))throw new Error("INVALID_MODEL_DIRECTORY_QUERY");
    db.exec("BEGIN");
    try{
      const meta=db.prepare("SELECT revision FROM catalogue_meta WHERE singleton=1").get();
      if(!meta||scope.snapshotRevision&&scope.snapshotRevision!==meta.revision)throw Error("REVISION_CHANGED");
      const {cursor,snapshotRevision,...base}=scope;
      const queryKey=createHmac("sha256",cursorKey).update("model-directory:"+canonical(base)).digest("base64url");
      const after=cursor?decode(cursor):undefined;
      if(after&&(after.queryKey!==queryKey||after.revision!==meta.revision||!Number.isSafeInteger(after.rowId)||after.rowId<1))throw Error("CURSOR_SCOPE_MISMATCH");
      const boundary=after?db.prepare("SELECT model_key FROM equipment_reference_models WHERE rowid=?").get(after.rowId):undefined;
      if(after&&!boundary)throw Error("CURSOR_BOUNDARY_MISSING");
      const terms=(scope.search||"").match(/[\p{L}\p{N}]+/gu)||[];
      if(scope.search&&(!terms.length||terms.length>24))throw Error("INVALID_SEARCH");
      const filters=[],params=[];
      if(terms.length){filters.push("equipment_reference_fts MATCH ?");params.push(terms.map(t=>'"'+t+'"*').join(" AND "));}
      if(boundary){filters.push("m.model_key>?");params.push(boundary.model_key);}
      const rows=db.prepare(`SELECT m.rowid,m.summary FROM equipment_reference_models m ${terms.length?"JOIN equipment_reference_fts ON equipment_reference_fts.rowid=m.rowid":""} ${filters.length?"WHERE "+filters.join(" AND "):""} ORDER BY m.model_key LIMIT ?`).all(...params,scope.pageSize+1);
      const more=rows.length>scope.pageSize,shown=rows.slice(0,scope.pageSize);
      const nextCursor=more?encode({queryKey,revision:meta.revision,rowId:shown.at(-1).rowid}):undefined;
      db.exec("COMMIT");
      return {schemaVersion:1,scope,snapshotRevision:meta.revision,models:shown.map(r=>JSON.parse(r.summary)),hasNextPage:more,...(nextCursor?{nextCursor}:{})};
    }catch(e){db.exec("ROLLBACK");throw e;}
  }
  return {publish,search,fitment,models,
    publicationContext:()=>({businessAccountId,providerId}),
    publicationAudit:revision=>{const row=db.prepare("SELECT * FROM equipment_publication_audit WHERE revision=?").get(revision);return row?{revision:row.revision,sourceRevision:row.source_revision,approvalRevision:row.approval_revision,coverage:JSON.parse(row.coverage)}:undefined;},
    close:()=>db.close()};
}
