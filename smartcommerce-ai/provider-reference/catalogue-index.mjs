// Standalone POS-side reference, Node 22+. No network or production database changes.
// Input must already be a merchant-approved public projection, not an employee export.
import { DatabaseSync } from "node:sqlite";
import { createHmac,randomBytes,timingSafeEqual } from "node:crypto";

const keys=["id","sku","name","active","online_available","category_id","brand_name","model_number","manufacturer_part_number","description","image_path","price","tax_rate","is_rental","is_service","rentable","repairable","branch_id","branch_stock_qty","branch_min_stock","barcode","equipment_family","model_variant","compatible_models","assembly","parent_part_number","diagram_reference"];
const validText=(v,n=200)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
const norm=v=>String(v??"").toLowerCase();
const projection=row=>Object.fromEntries(keys.filter(k=>row[k]!==undefined&&row[k]!==null&&["string","number","boolean"].includes(typeof row[k])).map(k=>[k,row[k]]));
const canonical=x=>JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))));
export function createCatalogueIndex({businessAccountId,providerId,filename=":memory:",cursorKey=randomBytes(32)}){
  if(!validText(businessAccountId)||!validText(providerId)||!Buffer.isBuffer(cursorKey)||cursorKey.length<32)throw new Error("INVALID_INDEX_CONTEXT");
  const db=new DatabaseSync(filename);
  db.exec(`CREATE TABLE IF NOT EXISTS catalogue_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1),business TEXT NOT NULL, provider TEXT NOT NULL,revision TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS catalogue_revisions (revision TEXT PRIMARY KEY);
    INSERT OR IGNORE INTO catalogue_revisions SELECT revision FROM catalogue_meta;
    CREATE TABLE IF NOT EXISTS catalogue_rows (row_id INTEGER PRIMARY KEY,branch TEXT NOT NULL,id TEXT NOT NULL,sku TEXT NOT NULL,name_key TEXT NOT NULL,category TEXT NOT NULL,brand TEXT NOT NULL,barcode TEXT NOT NULL,rentable INTEGER NOT NULL,payload TEXT NOT NULL, UNIQUE(branch,id));
    CREATE INDEX IF NOT EXISTS catalogue_browse ON catalogue_rows(branch,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_category ON catalogue_rows(branch,category,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_brand ON catalogue_rows(branch,brand,name_key,id);
    CREATE INDEX IF NOT EXISTS catalogue_sku ON catalogue_rows(branch,sku);
    CREATE INDEX IF NOT EXISTS catalogue_barcode ON catalogue_rows(branch,barcode);
    CREATE VIRTUAL TABLE IF NOT EXISTS catalogue_fts USING fts5(name,sku,model,description,brand,part,tokenize='unicode61');`);
  const existing=db.prepare("SELECT * FROM catalogue_meta WHERE singleton=1").get();
  if(existing&&(existing.business!==businessAccountId||existing.provider!==providerId)){db.close();throw new Error("INDEX_TENANT_MISMATCH");}
  const insert=db.prepare("INSERT INTO catalogue_rows(branch,id,sku,name_key,category,brand,barcode,rentable,payload) VALUES(?,?,?,?,?,?,?,?,?)");
  const fts=db.prepare("INSERT INTO catalogue_fts(rowid,name,sku,model,description,brand,part) VALUES(?,?,?,?,?,?,?)");
  const sign=payload=>createHmac("sha256",cursorKey).update(payload).digest("base64url");
  const encode=value=>{const payload=Buffer.from(JSON.stringify(value)).toString("base64url");return payload+"."+sign(payload);};
  function decode(value){
    if(!validText(value,512))throw new Error("INVALID_CURSOR");
    const [p,s,...rest]=value.split(".");
    const expected=Buffer.from(sign(p||"")),actual=Buffer.from(s||"");
    if(rest.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new Error("INVALID_CURSOR");
    return JSON.parse(Buffer.from(p,"base64url").toString());
  }
  function publish(rows,revision){
    if(!validText(revision,100)||!/^[A-Za-z0-9._~=-]+$/.test(revision))throw new Error("INVALID_REVISION");
    db.exec("BEGIN IMMEDIATE");
    try{
      const prior=db.prepare("SELECT revision FROM catalogue_revisions WHERE revision=?").get(revision);
      if(prior)throw new Error("REVISION_REUSE");
      db.prepare("INSERT INTO catalogue_revisions VALUES(?)").run(revision);
      db.exec("DELETE FROM catalogue_rows; DELETE FROM catalogue_fts;");
      let count=0;
      for(const source of rows){
        // Unpublished records are not indexed or served; malformed published rows abort the revision.
        if(![1,true].includes(source.active)||![1,true].includes(source.online_available))continue;
        if(!validText(source.id)||!validText(source.sku)||!validText(source.name,500)||source.branch_id!==undefined&&!validText(source.branch_id))throw new Error("INVALID_PRODUCT_PROJECTION");
        const row=projection(source);
        const inserted=insert.run(row.branch_id||"",row.id,row.sku,norm(row.name),String(row.category_id||""),String(row.brand_name||""),String(row.barcode||""),[true,1].includes(row.rentable)||[true,1].includes(row.is_rental)?1:0,JSON.stringify(row));
        fts.run(inserted.lastInsertRowid,row.name,row.sku,String(row.model_number||""),String(row.description||""),String(row.brand_name||""),String(row.manufacturer_part_number||""));
        count++;
      }
      db.prepare("INSERT INTO catalogue_meta VALUES(1,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision").run(businessAccountId,providerId,revision);
      db.exec("COMMIT");return count;
    }catch(error){db.exec("ROLLBACK");throw error;}
  }
  function search(scope){
    const allowed=new Set(["businessAccountId","providerId","pageSize","search","categoryId","brand","branchId","sku","barcode","rentable","sort","cursor","snapshotRevision"]);
    if(!scope||Object.keys(scope).some(k=>!allowed.has(k))||scope.businessAccountId!==businessAccountId||scope.providerId!==providerId||!Number.isInteger(scope.pageSize)||scope.pageSize<1||scope.pageSize>48||!["best","name"].includes(scope.sort)||["categoryId","brand","branchId","sku","barcode"].some(k=>scope[k]!==undefined&&!validText(scope[k]))||scope.search!==undefined&&!validText(scope.search,300)||scope.rentable!==undefined&&scope.rentable!==true||Boolean(scope.cursor)!==Boolean(scope.snapshotRevision))throw new Error("INVALID_QUERY");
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
      const ftsWhere=terms.length?"JOIN catalogue_fts ON r.row_id=catalogue_fts.rowid":"";
      if(terms.length){where.push("catalogue_fts MATCH ?");params.push(terms.map(term=>'"'+term.replaceAll('"','""')+'"*').join(" AND "));}
      const rank=scope.sort==="best"&&scope.search?"CASE WHEN lower(r.sku)=? THEN 0 WHEN r.name_key=? THEN 1 ELSE 2 END":"0";
      const rankParams=rank==="0"?[]:[norm(scope.search),norm(scope.search)];
      const continuation=after?"WHERE (rank,name_key,id)>(?,?,?)":"";
      const sql=`WITH matches AS (SELECT r.row_id,r.id,r.name_key,r.payload,${rank} AS rank FROM catalogue_rows r ${ftsWhere} WHERE ${where.join(" AND ")}) SELECT * FROM matches ${continuation} ORDER BY rank,name_key,id LIMIT ?`;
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
  return {publish,search,close:()=>db.close()};
}
