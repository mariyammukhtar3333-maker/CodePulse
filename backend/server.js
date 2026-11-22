require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const initSqlJs = require("sql.js");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
const OWNER_SETUP_KEY = process.env.OWNER_SETUP_KEY;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://127.0.0.1:5500";
const DB_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DB_DIR, "codepulse.sqlite");
const UPLOAD_DIR = path.join(__dirname, "uploads");
fs.mkdirSync(DB_DIR, {recursive:true});
fs.mkdirSync(UPLOAD_DIR, {recursive:true});

app.use(helmet({crossOriginResourcePolicy:{policy:"cross-origin"}}));
app.use(cors({origin:CLIENT_ORIGIN, credentials:true}));
app.use(express.json({limit:"1mb"}));
app.use(cookieParser());
app.use(rateLimit({windowMs:15*60*1000, limit:180}));

let db;
const schema = `
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','manager','employee','client')),
 department TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS projects (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
 client_id INTEGER, manager_id INTEGER, status TEXT DEFAULT 'planning',
 due_date TEXT DEFAULT '', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tasks (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, title TEXT NOT NULL,
 description TEXT DEFAULT '', assigned_to INTEGER, status TEXT DEFAULT 'todo',
 priority TEXT DEFAULT 'normal', due_date TEXT DEFAULT '', created_by INTEGER,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS submissions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, client_id INTEGER NOT NULL,
 file_name TEXT NOT NULL, stored_name TEXT NOT NULL, note TEXT DEFAULT '',
 status TEXT DEFAULT 'submitted', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS feedback (
 id INTEGER PRIMARY KEY AUTOINCREMENT, submission_id INTEGER NOT NULL, manager_id INTEGER NOT NULL,
 message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS meetings (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, starts_at TEXT NOT NULL,
 agenda TEXT DEFAULT '', created_by INTEGER, department TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS attendance (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, work_date TEXT NOT NULL,
 status TEXT DEFAULT 'present', UNIQUE(user_id, work_date)
);
CREATE TABLE IF NOT EXISTS leave_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, from_date TEXT NOT NULL,
 to_date TEXT NOT NULL, reason TEXT DEFAULT '', status TEXT DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS payroll (
 id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, period TEXT NOT NULL,
 amount REAL NOT NULL, status TEXT DEFAULT 'pending', distributed_by INTEGER,
 approved_by INTEGER, note TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS invitations (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, role TEXT NOT NULL,
 token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used INTEGER DEFAULT 0,
 created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS manager_permissions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, manager_id INTEGER NOT NULL,
 permission TEXT NOT NULL, allowed INTEGER DEFAULT 0, UNIQUE(manager_id, permission)
);
CREATE TABLE IF NOT EXISTS task_submissions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
 file_name TEXT NOT NULL, stored_name TEXT NOT NULL, note TEXT DEFAULT '',
 status TEXT DEFAULT 'submitted', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS task_feedback (
 id INTEGER PRIMARY KEY AUTOINCREMENT, submission_id INTEGER NOT NULL, manager_id INTEGER NOT NULL,
 message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`;
function run(sql,p=[]){db.run(sql,p);}
function rows(sql,p=[]){const s=db.prepare(sql);s.bind(p);const a=[];while(s.step())a.push(s.getAsObject());s.free();return a;}
function one(sql,p=[]){return rows(sql,p)[0]||null;}
function persist(){fs.writeFileSync(DB_FILE,Buffer.from(db.export()));}
function safeUser(u){if(!u)return null;const {password_hash,...x}=u;return x;}
function tokenFor(u){return jwt.sign({id:u.id,role:u.role},JWT_SECRET,{expiresIn:"8h"});}
function setCookie(res,t){res.cookie("codepulse_session",t,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:8*60*60*1000});}
function auth(req,res,next){
 const t=req.cookies.codepulse_session||(req.headers.authorization||"").replace(/^Bearer /,"");
 if(!t)return res.status(401).json({error:"Please log in first."});
 try{const p=jwt.verify(t,JWT_SECRET);const u=one("SELECT * FROM users WHERE id=? AND active=1",[p.id]);if(!u)return res.status(401).json({error:"Account is unavailable."});req.user=safeUser(u);next();}
 catch{return res.status(401).json({error:"Session expired. Please log in again."});}
}
function roles(...r){return(req,res,next)=>r.includes(req.user.role)?next():res.status(403).json({error:"You do not have permission."});}
function managerCan(permission){return(req,res,next)=>{
 if(req.user.role==="owner")return next();
 if(req.user.role!=="manager")return res.status(403).json({error:"Manager access required."});
 const p=one("SELECT allowed FROM manager_permissions WHERE manager_id=? AND permission=?",[req.user.id,permission]);
 if(p&&Number(p.allowed)===1)return next();
 return res.status(403).json({error:"Owner has not granted this permission."});
};}
function managerOwnsClient(managerId,clientId){return !!one("SELECT id FROM users WHERE id=? AND role='client' AND manager_id=?",[clientId,managerId]);}
function managerOwnsProject(managerId,projectId){return !!one("SELECT id FROM projects WHERE id=? AND manager_id=?",[projectId,managerId]);}
function fail(res,e){console.error(e);res.status(500).json({error:"Server error. Check the backend terminal."});}
const storage=multer.diskStorage({destination:(_,__,cb)=>cb(null,UPLOAD_DIR),filename:(_,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).slice(0,10))});
const upload=multer({storage,limits:{fileSize:15*1024*1024}});
const permissions=["create_clients","manage_projects","manage_department_tasks","review_submissions","schedule_meetings","distribute_payroll"];
app.get("/api/health",(_,res)=>res.json({status:"ok",app:"CodePulse",database:"SQLite"}));

app.post("/api/setup/owner",async(req,res)=>{
 try{
  if(one("SELECT id FROM users WHERE role='owner'"))return res.status(409).json({error:"Owner already exists."});
  if(!OWNER_SETUP_KEY||req.body.setupKey!==OWNER_SETUP_KEY)return res.status(403).json({error:"Invalid setup key. Check backend/.env."});
  const {name,email,password}=req.body;
  if(!name||!email||!password||password.length<10)return res.status(400).json({error:"Enter name, email and password (minimum 10 characters)."});
  const h=await bcrypt.hash(password,12);run("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'owner')",[name.trim(),email.trim().toLowerCase(),h]);persist();
  res.status(201).json({message:"Owner account created. Please log in."});
 }catch(e){fail(res,e);}
});
app.post("/api/auth/login",async(req,res)=>{
 try{const u=one("SELECT * FROM users WHERE email=? AND active=1",[String(req.body.email||"").trim().toLowerCase()]);
 if(!u||!(await bcrypt.compare(String(req.body.password||""),u.password_hash)))return res.status(401).json({error:"Email or password is incorrect."});
 setCookie(res,tokenFor(u));res.json({user:safeUser(u)});
 }catch(e){fail(res,e);}
});
app.get("/api/auth/me",auth,(req,res)=>res.json({user:req.user}));
app.post("/api/auth/logout",(_,res)=>{res.clearCookie("codepulse_session");res.json({message:"Logged out."});});
app.post("/api/auth/activate",async(req,res)=>{
 try{
  const {token,password}=req.body;if(!token||!password||password.length<10)return res.status(400).json({error:"Activation token and password (10+ characters) are required."});
  const hash=crypto.createHash("sha256").update(token).digest("hex");
  const inv=one("SELECT * FROM invitations WHERE token_hash=? AND used=0 AND expires_at>datetime('now')",[hash]);
  if(!inv)return res.status(400).json({error:"Activation link is invalid or expired."});
  const u=one("SELECT * FROM users WHERE email=?",[inv.email]);if(!u)return res.status(404).json({error:"Invited account not found."});
  const pw=await bcrypt.hash(password,12);run("UPDATE users SET password_hash=?,active=1 WHERE id=?",[pw,u.id]);run("UPDATE invitations SET used=1 WHERE id=?",[inv.id]);persist();res.json({message:"Account activated. You can now log in."});
 }catch(e){fail(res,e);}
});
app.post("/api/auth/change-password",auth,async(req,res)=>{
 try{const u=one("SELECT * FROM users WHERE id=?",[req.user.id]);if(!(await bcrypt.compare(String(req.body.currentPassword||""),u.password_hash)))return res.status(400).json({error:"Current password is incorrect."});
 const p=String(req.body.newPassword||"");if(p.length<10)return res.status(400).json({error:"New password must be at least 10 characters."});
 run("UPDATE users SET password_hash=? WHERE id=?",[await bcrypt.hash(p,12),u.id]);persist();res.json({message:"Password changed."});
 }catch(e){fail(res,e);}
});

async function createInvitedUser({name,email,role,department,managerId,createdBy},res){
 const cleanEmail=String(email||"").trim().toLowerCase();
 if(!name||!cleanEmail||!["manager","employee","client"].includes(role))return res.status(400).json({error:"Name, valid email and role are required."});
 if(one("SELECT id FROM users WHERE email=?",[cleanEmail]))return res.status(409).json({error:"This email already has an account."});
 const randomPassword=crypto.randomBytes(32).toString("hex");
 const hash=await bcrypt.hash(randomPassword,12);
 run("INSERT INTO users(name,email,password_hash,role,department,manager_id,active) VALUES(?,?,?,?,?,?,1)",[String(name).trim(),cleanEmail,hash,role,department||"",managerId||null]);
 const id=one("SELECT last_insert_rowid() id").id;
 const token=crypto.randomBytes(32).toString("hex"),tokenHash=crypto.createHash("sha256").update(token).digest("hex");
 run("INSERT INTO invitations(email,role,token_hash,expires_at,created_by) VALUES(?,?,?,datetime('now','+48 hours'),?)",[cleanEmail,role,tokenHash,createdBy]);
 persist();
 res.status(201).json({message:"Account created. Copy the activation link and share it securely with the user.",userId:id,activationUrl:`${CLIENT_ORIGIN}/activate.html?token=${token}`});
}
app.get("/api/users",auth,roles("owner","manager"),(req,res)=>{
 const list=req.user.role==="owner"
 ?rows("SELECT id,name,email,role,department,active,manager_id,created_at FROM users ORDER BY id DESC")
 :rows("SELECT id,name,email,role,department,active,manager_id,created_at FROM users WHERE manager_id=? OR (role='employee' AND department=?) ORDER BY id DESC",[req.user.id,req.user.department]);
 res.json(list);
});
app.post("/api/users",auth,roles("owner"),async(req,res)=>{
 try{const {name,email,role,department}=req.body;await createInvitedUser({name,email,role,department,createdBy:req.user.id},res);}catch(e){fail(res,e);}
});
app.post("/api/clients",auth,roles("owner","manager"),managerCan("create_clients"),async(req,res)=>{
 try{const managerId=req.user.role==="manager"?req.user.id:(Number(req.body.managerId)||null);
 if(req.user.role==="owner"&&managerId&&!one("SELECT id FROM users WHERE id=? AND role='manager'",[managerId]))return res.status(400).json({error:"Select a valid manager."});
 await createInvitedUser({name:req.body.name,email:req.body.email,role:"client",managerId,createdBy:req.user.id},res);
 }catch(e){fail(res,e);}
});
app.patch("/api/users/:id/active",auth,roles("owner"),(req,res)=>{
 run("UPDATE users SET active=? WHERE id=? AND role<>'owner'",[req.body.active?1:0,req.params.id]);persist();res.json({message:"Account status updated."});
});
app.get("/api/managers/:id/permissions",auth,roles("owner"),(req,res)=>res.json(rows("SELECT permission,allowed FROM manager_permissions WHERE manager_id=?",[req.params.id])));
app.put("/api/managers/:id/permissions",auth,roles("owner"),(req,res)=>{
 const m=one("SELECT id FROM users WHERE id=? AND role='manager'",[req.params.id]);if(!m)return res.status(404).json({error:"Manager not found."});
 for(const p of permissions)run("INSERT INTO manager_permissions(manager_id,permission,allowed) VALUES(?,?,?) ON CONFLICT(manager_id,permission) DO UPDATE SET allowed=excluded.allowed",[m.id,p,req.body.permissions&&req.body.permissions[p]?1:0]);
 persist();res.json({message:"Manager permissions saved."});
});
app.get("/api/projects",auth,(req,res)=>{
 let q="SELECT p.*,c.name client_name,m.name manager_name FROM projects p LEFT JOIN users c ON c.id=p.client_id LEFT JOIN users m ON m.id=p.manager_id";
 if(req.user.role==="owner")return res.json(rows(q+" ORDER BY p.id DESC"));
 if(req.user.role==="manager")return res.json(rows(q+" WHERE p.manager_id=? ORDER BY p.id DESC",[req.user.id]));
 if(req.user.role==="client")return res.json(rows(q+" WHERE p.client_id=? ORDER BY p.id DESC",[req.user.id]));
 return res.json(rows("SELECT DISTINCT p.* FROM projects p JOIN tasks t ON t.project_id=p.id WHERE t.assigned_to=? ORDER BY p.id DESC",[req.user.id]));
});
app.post("/api/projects",auth,roles("owner","manager"),managerCan("manage_projects"),(req,res)=>{
 const {name,description,clientId,dueDate,managerId}=req.body;if(!name)return res.status(400).json({error:"Project name is required."});
 const client=clientId?one("SELECT id FROM users WHERE id=? AND role='client'",[clientId]):null;if(clientId&&!client)return res.status(400).json({error:"Client not found."});
 const assignedManager=req.user.role==="manager"?req.user.id:(Number(managerId)||null);
 if(req.user.role==="manager"&&clientId&&!managerOwnsClient(req.user.id,Number(clientId)))return res.status(403).json({error:"This client is not assigned to you."});
 if(req.user.role==="owner"&&assignedManager&&!one("SELECT id FROM users WHERE id=? AND role='manager'",[assignedManager]))return res.status(400).json({error:"Manager not found."});
 run("INSERT INTO projects(name,description,client_id,manager_id,due_date,created_by) VALUES(?,?,?,?,?,?)",[name,description||"",clientId||null,assignedManager,dueDate||"",req.user.id]);persist();res.status(201).json({message:"Project created."});
});
app.get("/api/tasks",auth,(req,res)=>{
 if(req.user.role==="owner")return res.json(rows("SELECT t.*,p.name project_name,u.name employee_name FROM tasks t JOIN projects p ON p.id=t.project_id LEFT JOIN users u ON u.id=t.assigned_to ORDER BY t.id DESC"));
 if(req.user.role==="manager")return res.json(rows("SELECT t.*,p.name project_name,u.name employee_name FROM tasks t JOIN projects p ON p.id=t.project_id LEFT JOIN users u ON u.id=t.assigned_to WHERE p.manager_id=? ORDER BY t.id DESC",[req.user.id]));
 return res.json(rows("SELECT t.*,p.name project_name FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.assigned_to=? ORDER BY t.id DESC",[req.user.id]));
});
app.post("/api/tasks",auth,roles("owner","manager"),managerCan("manage_department_tasks"),(req,res)=>{
 const {projectId,title,description,assignedTo,dueDate,priority}=req.body;const p=one("SELECT * FROM projects WHERE id=?",[projectId]);if(!p||!title)return res.status(400).json({error:"Choose a project and enter a task title."});
 if(req.user.role==="manager"&&p.manager_id!==req.user.id)return res.status(403).json({error:"You can only add tasks to your own projects."});
 if(assignedTo){
  const u=one("SELECT id,manager_id,department FROM users WHERE id=? AND role='employee'",[assignedTo]);
  if(!u)return res.status(400).json({error:"Select a valid employee."});
  if(req.user.role==="manager"&&u.manager_id!==req.user.id&&u.department!==req.user.department)return res.status(403).json({error:"You can only assign tasks to employees in your team."});
 }
 run("INSERT INTO tasks(project_id,title,description,assigned_to,due_date,priority,created_by) VALUES(?,?,?,?,?,?,?)",[projectId,title,description||"",assignedTo||null,dueDate||"",priority||"normal",req.user.id]);persist();res.status(201).json({message:"Task assigned."});
});
app.patch("/api/tasks/:id",auth,roles("owner","manager","employee"),(req,res)=>{
 const t=one("SELECT t.*,p.manager_id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.id=?",[req.params.id]);if(!t)return res.status(404).json({error:"Task not found."});
 if(req.user.role==="employee"&&t.assigned_to!==req.user.id)return res.status(403).json({error:"This task is not assigned to you."});
 if(req.user.role==="manager"&&t.manager_id!==req.user.id)return res.status(403).json({error:"This task is outside your projects."});
 run("UPDATE tasks SET status=? WHERE id=?",[req.body.status||t.status,t.id]);persist();res.json({message:"Task status updated."});
});
app.post("/api/tasks/:id/submissions",auth,roles("employee"),upload.single("file"),(req,res)=>{
 if(!req.file)return res.status(400).json({error:"Choose a file first."});
 const t=one("SELECT * FROM tasks WHERE id=? AND assigned_to=?",[req.params.id,req.user.id]);if(!t){fs.unlinkSync(req.file.path);return res.status(404).json({error:"Task not assigned to your account."});}
 run("INSERT INTO task_submissions(task_id,employee_id,file_name,stored_name,note) VALUES(?,?,?,?,?)",[t.id,req.user.id,req.file.originalname,req.file.filename,req.body.note||""]);run("UPDATE tasks SET status='submitted' WHERE id=?",[t.id]);persist();res.status(201).json({message:"Task file submitted."});
});
app.get("/api/task-submissions",auth,roles("owner","manager","employee"),(req,res)=>{
 if(req.user.role==="employee")return res.json(rows("SELECT s.*,t.title task_title,(SELECT message FROM task_feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM task_submissions s JOIN tasks t ON t.id=s.task_id WHERE s.employee_id=? ORDER BY s.id DESC",[req.user.id]));
 if(req.user.role==="owner")return res.json(rows("SELECT s.*,t.title task_title,u.name employee_name,(SELECT message FROM task_feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM task_submissions s JOIN tasks t ON t.id=s.task_id JOIN users u ON u.id=s.employee_id ORDER BY s.id DESC"));
 return res.json(rows("SELECT s.*,t.title task_title,u.name employee_name,(SELECT message FROM task_feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM task_submissions s JOIN tasks t ON t.id=s.task_id JOIN projects p ON p.id=t.project_id JOIN users u ON u.id=s.employee_id WHERE p.manager_id=? ORDER BY s.id DESC",[req.user.id]));
});
app.post("/api/task-submissions/:id/feedback",auth,roles("owner","manager"),(req,res)=>{
 const s=one("SELECT ts.*,p.manager_id FROM task_submissions ts JOIN tasks t ON t.id=ts.task_id JOIN projects p ON p.id=t.project_id WHERE ts.id=?",[req.params.id]);
 if(!s)return res.status(404).json({error:"Submission not found."});if(req.user.role==="manager"&&s.manager_id!==req.user.id)return res.status(403).json({error:"Submission is outside your department."});
 if(!req.body.message)return res.status(400).json({error:"Feedback is required."});
 run("INSERT INTO task_feedback(submission_id,manager_id,message) VALUES(?,?,?)",[s.id,req.user.id,req.body.message]);run("UPDATE task_submissions SET status=? WHERE id=?",[req.body.status==="approved"?"approved":"revision_requested",s.id]);persist();res.json({message:"Feedback saved."});
});
app.post("/api/projects/:id/submissions",auth,roles("client"),upload.single("file"),(req,res)=>{
 if(!req.file)return res.status(400).json({error:"Choose a file first."});const p=one("SELECT * FROM projects WHERE id=? AND client_id=?",[req.params.id,req.user.id]);
 if(!p){fs.unlinkSync(req.file.path);return res.status(404).json({error:"Project not found in your account."});}
 run("INSERT INTO submissions(project_id,client_id,file_name,stored_name,note) VALUES(?,?,?,?,?)",[p.id,req.user.id,req.file.originalname,req.file.filename,req.body.note||""]);persist();res.status(201).json({message:"Project file submitted."});
});
app.get("/api/submissions",auth,(req,res)=>{
 if(req.user.role==="client")return res.json(rows("SELECT s.*,(SELECT message FROM feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM submissions s WHERE client_id=? ORDER BY id DESC",[req.user.id]));
 if(req.user.role==="owner")return res.json(rows("SELECT s.*,p.name project_name,u.name client_name,(SELECT message FROM feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM submissions s JOIN projects p ON p.id=s.project_id JOIN users u ON u.id=s.client_id ORDER BY s.id DESC"));
 if(req.user.role==="manager")return res.json(rows("SELECT s.*,p.name project_name,u.name client_name,(SELECT message FROM feedback f WHERE f.submission_id=s.id ORDER BY f.id DESC LIMIT 1) last_feedback FROM submissions s JOIN projects p ON p.id=s.project_id JOIN users u ON u.id=s.client_id WHERE p.manager_id=? ORDER BY s.id DESC",[req.user.id]));
 return res.status(403).json({error:"Not allowed."});
});
app.post("/api/submissions/:id/feedback",auth,roles("owner","manager"),managerCan("review_submissions"),(req,res)=>{
 const s=one("SELECT s.*,p.manager_id FROM submissions s JOIN projects p ON p.id=s.project_id WHERE s.id=?",[req.params.id]);if(!s)return res.status(404).json({error:"Submission not found."});
 if(req.user.role==="manager"&&s.manager_id!==req.user.id)return res.status(403).json({error:"Submission is outside your projects."});
 if(!req.body.message)return res.status(400).json({error:"Feedback is required."});
 run("INSERT INTO feedback(submission_id,manager_id,message) VALUES(?,?,?)",[s.id,req.user.id,req.body.message]);run("UPDATE submissions SET status=? WHERE id=?",[req.body.status==="approved"?"approved":"revision_requested",s.id]);persist();res.json({message:"Feedback saved."});
});
app.get("/api/submissions/:id/feedback",auth,(req,res)=>{
 const s=one("SELECT s.*,p.manager_id FROM submissions s JOIN projects p ON p.id=s.project_id WHERE s.id=?",[req.params.id]);
 if(!s||(req.user.role==="client"&&s.client_id!==req.user.id)||(req.user.role==="manager"&&s.manager_id!==req.user.id))return res.status(404).json({error:"Submission not found."});
 res.json(rows("SELECT f.*,u.name manager_name FROM feedback f JOIN users u ON u.id=f.manager_id WHERE submission_id=? ORDER BY f.id",[s.id]));
});
app.get("/api/files/:kind/:id",auth,(req,res)=>{
 const {kind,id}=req.params;let file=null;
 if(kind==="client"){const s=one("SELECT s.*,p.manager_id FROM submissions s JOIN projects p ON p.id=s.project_id WHERE s.id=?",[id]);if(s&&(req.user.role==="owner"||(req.user.role==="client"&&s.client_id===req.user.id)||(req.user.role==="manager"&&s.manager_id===req.user.id)))file=s;}
 if(kind==="task"){const s=one("SELECT ts.*,t.assigned_to,p.manager_id FROM task_submissions ts JOIN tasks t ON t.id=ts.task_id JOIN projects p ON p.id=t.project_id WHERE ts.id=?",[id]);if(s&&(req.user.role==="owner"||(req.user.role==="employee"&&s.employee_id===req.user.id)||(req.user.role==="manager"&&s.manager_id===req.user.id)))file=s;}
 if(!file)return res.status(404).json({error:"File not found or access denied."});
 const full=path.join(UPLOAD_DIR,path.basename(file.stored_name));if(!fs.existsSync(full))return res.status(404).json({error:"Stored file is missing."});res.download(full,file.file_name);
});
app.get("/api/meetings",auth,(req,res)=>req.user.role==="owner"?res.json(rows("SELECT * FROM meetings ORDER BY starts_at")):res.json(rows("SELECT * FROM meetings WHERE department=? OR department='Company' ORDER BY starts_at",[req.user.department])));
app.post("/api/meetings",auth,roles("owner","manager"),managerCan("schedule_meetings"),(req,res)=>{
 const {title,startsAt,agenda,department}=req.body;if(!title||!startsAt)return res.status(400).json({error:"Title and date/time are required."});
 run("INSERT INTO meetings(title,starts_at,agenda,created_by,department) VALUES(?,?,?,?,?)",[title,startsAt,agenda||"",req.user.id,req.user.role==="manager"?req.user.department:(department||"Company")]);persist();res.status(201).json({message:"Meeting scheduled."});
});
app.post("/api/attendance",auth,roles("employee","manager"),(req,res)=>{const d=new Date().toISOString().slice(0,10);run("INSERT INTO attendance(user_id,work_date,status) VALUES(?,?,?) ON CONFLICT(user_id,work_date) DO UPDATE SET status='present'",[req.user.id,d,"present"]);persist();res.json({message:"Attendance marked."});});
app.get("/api/attendance",auth,(req,res)=>{
 if(req.user.role==="owner")return res.json(rows("SELECT a.*,u.name FROM attendance a JOIN users u ON u.id=a.user_id ORDER BY work_date DESC"));
 if(req.user.role==="manager")return res.json(rows("SELECT a.*,u.name FROM attendance a JOIN users u ON u.id=a.user_id WHERE u.manager_id=? OR u.department=? ORDER BY work_date DESC",[req.user.id,req.user.department]));
 return res.json(rows("SELECT * FROM attendance WHERE user_id=? ORDER BY work_date DESC",[req.user.id]));
});
app.post("/api/leave",auth,roles("employee","manager"),(req,res)=>{const {fromDate,toDate,reason}=req.body;if(!fromDate||!toDate)return res.status(400).json({error:"Leave dates required."});run("INSERT INTO leave_requests(user_id,from_date,to_date,reason) VALUES(?,?,?,?)",[req.user.id,fromDate,toDate,reason||""]);persist();res.status(201).json({message:"Leave request submitted."});});
app.get("/api/leave",auth,(req,res)=>{
 if(req.user.role==="owner")return res.json(rows("SELECT l.*,u.name FROM leave_requests l JOIN users u ON u.id=l.user_id ORDER BY l.id DESC"));
 if(req.user.role==="manager")return res.json(rows("SELECT l.*,u.name FROM leave_requests l JOIN users u ON u.id=l.user_id WHERE u.manager_id=? OR u.department=? ORDER BY l.id DESC",[req.user.id,req.user.department]));
 return res.json(rows("SELECT * FROM leave_requests WHERE user_id=? ORDER BY id DESC",[req.user.id]));
});
app.patch("/api/leave/:id",auth,roles("owner","manager"),(req,res)=>{const l=one("SELECT l.*,u.manager_id,u.department FROM leave_requests l JOIN users u ON u.id=l.user_id WHERE l.id=?",[req.params.id]);if(!l)return res.status(404).json({error:"Request not found."});if(req.user.role==="manager"&&l.manager_id!==req.user.id&&l.department!==req.user.department)return res.status(403).json({error:"Outside your team."});run("UPDATE leave_requests SET status=? WHERE id=?",[req.body.status==="approved"?"approved":"rejected",l.id]);persist();res.json({message:"Leave updated."});});
app.post("/api/payroll",auth,roles("manager"),managerCan("distribute_payroll"),(req,res)=>{const {employeeId,period,amount,note}=req.body;const e=one("SELECT id FROM users WHERE id=? AND role='employee' AND (manager_id=? OR department=?)",[employeeId,req.user.id,req.user.department]);if(!e||!period||!(Number(amount)>0))return res.status(400).json({error:"Choose a valid team employee and amount."});run("INSERT INTO payroll(employee_id,period,amount,distributed_by,note) VALUES(?,?,?,?,?)",[employeeId,period,Number(amount),req.user.id,note||""]);persist();res.status(201).json({message:"Payroll sent for owner approval."});});
app.patch("/api/payroll/:id/approve",auth,roles("owner"),(req,res)=>{run("UPDATE payroll SET status='approved',approved_by=? WHERE id=?",[req.user.id,req.params.id]);persist();res.json({message:"Payroll approved."});});
app.get("/api/payroll",auth,(req,res)=>{
 if(req.user.role==="owner")return res.json(rows("SELECT p.*,u.name employee_name FROM payroll p JOIN users u ON u.id=p.employee_id ORDER BY p.id DESC"));
 if(req.user.role==="manager")return res.json(rows("SELECT p.*,u.name employee_name FROM payroll p JOIN users u ON u.id=p.employee_id WHERE u.manager_id=? OR u.department=? ORDER BY p.id DESC",[req.user.id,req.user.department]));
 if(req.user.role==="employee")return res.json(rows("SELECT * FROM payroll WHERE employee_id=? ORDER BY id DESC",[req.user.id]));
 return res.status(403).json({error:"Not allowed."});
});
app.use((err,req,res,next)=>{if(err instanceof multer.MulterError)return res.status(400).json({error:err.message});console.error(err);res.status(500).json({error:"Unexpected server error."});});
(async()=>{
 if(!JWT_SECRET||JWT_SECRET.length<32||!OWNER_SETUP_KEY)throw new Error("Set JWT_SECRET (32+ chars) and OWNER_SETUP_KEY in backend/.env before starting.");
 const SQL=await initSqlJs();db=fs.existsSync(DB_FILE)?new SQL.Database(new Uint8Array(fs.readFileSync(DB_FILE))):new SQL.Database();
 db.run(schema);
 const cols=rows("PRAGMA table_info(users)").map(x=>x.name);if(!cols.includes("manager_id"))db.run("ALTER TABLE users ADD COLUMN manager_id INTEGER");
 persist();app.listen(PORT,()=>console.log(`CodePulse API running at http://localhost:${PORT}`));
})();
