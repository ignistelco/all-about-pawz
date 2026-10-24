"use client";
// ============================================================================
// THE CLASSROOM CANVAS — MOUNTED, LMS-BACKED (verdict updated 2026-10-22;
// this header replaces the 2026-10-16 "DO NOT MOUNT / island" verdict,
// whose facts no longer hold).
//
//   · Data layer: src/lib/lms/classroom.ts over lms.* (courses, modules,
//     lessons, enrollments) — the island `course` table is out of this
//     canvas's path.
//   · Identity: the portal session via /api/identity (classroomLearner:
//     learner_profiles.preferred_name → account name) — the island
//     visitor cookie no longer keys this component, and the learner
//     nameplate renders the signed-in person's name.
//   · The door: the customer portal's Learn entry opens THIS canvas
//     (owner's ruling 2026-10-22) — enrolled → your course inside the
//     canvas; not enrolled → the published catalog is presented inside
//     the canvas to start learning.
//   · BL-7 convergence (2026-10-23): the §6.16 depth that used to live
//     only on the portal face now lives here too, over the SAME APIs
//     (→ lms.*): Books & Reads, Media and Share via
//     /api/customer/learn/sections, gamification (badges, points,
//     streaks, mastery, confidence, momentum) via
//     /api/customer/learn/home, and global + voice search via
//     /api/customer/learn/search — canvas search no longer stops at
//     already-loaded courses and work.
//   · Known island residue in the wider family (tracked in the deep
//     dive, not hidden): /api/professor, /api/learner-professor and
//     /api/knowledge still run on the island store, and the Atlas→Press
//     generate save lands outside lms.*.
// ============================================================================
import {useEffect,useRef,useState, type ReactNode} from "react";
import {BookOpen,GraduationCap,CalendarDays,MessageSquare,FolderOpen,StickyNote,ClipboardList,House,Video,Library,ChevronRight,ChevronLeft,ArrowUpRight,ArrowRight,ArrowLeft,Volume2,VolumeX,Hand,Search,Settings,Send,Check,CheckCheck,Clock3,Pause,Play,X,FileText,Target,HelpCircle,Headphones,ExternalLink,Upload,Plus,Mic,Square,RefreshCw,Layers,NotebookPen,Link2,ShieldCheck,ChevronDown,Bell,LogOut,Share2,Trophy,BookMarked,Clapperboard,Flame,Award,Copy,UserPlus,Users} from "lucide-react";

import CourseBuilder from "./course-builder";

type Tool="lesson"|"courses"|"companion"|"assignments"|"quizzes"|"submissions"|"grades"|"resources"|"calendar"|"inbox"|"meeting"|"notes"|"evidence"|"files"|"ledger"|"books"|"media"|"share"|"progress"|"alerts"|"settings";
type Course={id:number;title:string;grade:string;area:string;statute:string;companion:any};
const TOOLS:[Tool,string,any][]=[["lesson","Classroom",House],["courses","My courses",GraduationCap],["companion","Companion",BookOpen],["assignments","Assignments",ClipboardList],["quizzes","Quizzes",HelpCircle],["grades","Grades",GraduationCap],["progress","Progress",Trophy],["notes","Notebook",NotebookPen],["books","Books",BookMarked],["resources","Resources",Library],["calendar","Calendar",CalendarDays],["inbox","Inbox",MessageSquare],["files","Files",FolderOpen],["media","Media",Clapperboard],["meeting","Meeting",Video],["share","Share",Share2],["alerts","Notifications",Bell],["settings","Settings",Settings]];
const EMPTY={notes:[],events:[],files:[],assignments:[],messages:[],evidence:[]};
const EMPTY_SCHOOL={enrollments:[],schedule:[],grades:[],submissions:[],meetings:[],inbox:[],resources:[],events:[],schoolDate:""};
function short(c:any){return c?.title||"Course"}
function initialsOf(name:any){const parts=String(name||"Learner").trim().split(/\s+/).filter(Boolean);return ((parts[0]?.[0]||"L")+(parts.length>1?parts[parts.length-1][0]:"")).toUpperCase()}
function clock(value:string){if(!value)return"—";return new Date(value).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit"})}
function subjectColor(c:any){const s=short(c);return /Bio/i.test(s)?"#187b65":/Algebra/i.test(s)?"#0e7490":/English/i.test(s)?"#7761a6":/History/i.test(s)?"#c2410c":"#547590"}
function zoomEmbed(url:string){try{const u=new URL(url);const m=u.pathname.match(/^\/j\/(\d+)/);if(m)return `https://zoom.us/wc/${m[1]}/join${u.search||""}`;return url}catch{return url}}
function workItems(c:Course){return [
 ...(c.companion?.independentPractice||[]).map((title:string,i:number)=>({key:`practice-${i}`,title,kind:"Assignment",course:c})),
 ...(c.companion?.appliedProject?[{key:"project",title:c.companion.appliedProject.title,kind:"Project",course:c}]:[]),
 ...(c.companion?.sections||[]).flatMap((s:any,l:number)=>(s.checks||[]).map((title:string,i:number)=>({key:`check-${l}-${i}`,title,kind:"Quiz",course:c})))
]}
async function api(url:string,body?:any){
  let r:Response;
  try{r=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:undefined)}
  catch{return Promise.reject(new Error("The classroom service is starting up. Please wait a moment and try again."))}
  const ct=r.headers.get("content-type")||"";
  if(!ct.includes("application/json")){
    // Server returned HTML (error page or gateway) — not a JSON response.
    throw new Error(r.ok?"The classroom service is reconnecting. Please retry in a moment.":"The classroom service is starting up. Please wait and try again.")
  }
  let j:any;
  try{j=await r.json()}catch{throw new Error("The classroom service returned an unreadable response. Please retry.")}
  if(!r.ok)throw Error(j.error||"Request failed");
  return j
}
function Empty({title,children}:{title:string;children?:ReactNode}){return <div className="empty-state"><BookOpen size={28}/><h3>{title}</h3><p>{children}</p></div>}

export default function Classroom(){
 const [courses,setCourses]=useState<Course[]>([]),[active,setActive]=useState<number>(0),[snap,setSnap]=useState<any>(null),[messages,setMessages]=useState<any[]>([]);
 const [ws,setWs]=useState<any>(EMPTY),[school,setSchool]=useState<any>(EMPTY_SCHOOL),[identity,setIdentity]=useState<any>(null);
 const [displayName,setDisplayName]=useState("");const [notesTab,setNotesTab]=useState<"all"|"mine">("all");const [shareNote,setShareNote]=useState(false);const [aiModels,setAiModels]=useState<string[]>([]);const [aiModel,setAiModel]=useState("");
 const [catalog,setCatalog]=useState<any[]>([]);
 const [tool,setTool]=useState<Tool>("lesson"),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[loaded,setLoaded]=useState(false);
 const [question,setQuestion]=useState(""),[draft,setDraft]=useState(""),[note,setNote]=useState(""),[savedNote,setSavedNote]=useState(false);
 const [voice,setVoice]=useState(false),[speaking,setSpeaking]=useState(false),[transcript,setTranscript]=useState(false),[now,setNow]=useState(Date.now());
 const [search,setSearch]=useState(""),[allWork,setAllWork]=useState(true),[focusTab,setFocusTab]=useState<"learn"|"check"|"overview">("learn");
 const [bookPage,setBookPage]=useState(0),[support,setSupport]=useState<"updates"|"submissions">("updates"),[messageDraft,setMessageDraft]=useState("");
 const [mobilePanel,setMobilePanel]=useState<"work"|"day"|"attention">("work"),[cohost,setCohost]=useState(false),[classrooms,setClassrooms]=useState<any[]>([]),[resolution,setResolution]=useState("");
 const [meetingLink,setMeetingLink]=useState(""),[meetingLinks,setMeetingLinks]=useState<Record<string,string>>({});
 const [liveSessions,setLiveSessions]=useState<any[]>([]),[liveSessionsLoaded,setLiveSessionsLoaded]=useState(false);
 useEffect(()=>{if(tool==="meeting"&&!liveSessionsLoaded){fetch("/api/customer/learn/live-sessions",{cache:"no-store"}).then(r=>r.json()).then(j=>{setLiveSessions(Array.isArray(j.sessions)?j.sessions:[]);setLiveSessionsLoaded(true)}).catch(()=>setLiveSessionsLoaded(true))}},[tool,liveSessionsLoaded]);
 const scroll=useRef<HTMLDivElement>(null),lock=useRef(false),video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null);
 const [camera,setCamera]=useState(false),[cameraError,setCameraError]=useState("");
 // BL-7 depth state: the portal-face payloads, loaded lazily per tool.
 const [learnHome,setLearnHome]=useState<any>(null),[booksData,setBooksData]=useState<any>(null),[mediaData,setMediaData]=useState<any>(null),[shareData,setShareData]=useState<any>(null);
 const [depthBusy,setDepthBusy]=useState(""),[depthError,setDepthError]=useState<Record<string,string>>({});
 const [gResults,setGResults]=useState<any>(null),[listening,setListening]=useState(false);
 const [bookTab,setBookTab]=useState<"continue"|"finished"|"library"|"add">("continue"),[addingId,setAddingId]=useState(""),[highlightId,setHighlightId]=useState("");
 const [mediaFilter,setMediaFilter]=useState("all"),[mediaTranscript,setMediaTranscript]=useState("");
 const [shareResource,setShareResource]=useState(""),[shareExpiry,setShareExpiry]=useState("never"),[createdLink,setCreatedLink]=useState(""),[copiedLink,setCopiedLink]=useState(false);
 const [groupName,setGroupName]=useState(""),[groupDesc,setGroupDesc]=useState(""),[inviteGroup,setInviteGroup]=useState(""),[inviteUser,setInviteUser]=useState(""),[contacts,setContacts]=useState<any>(null),[inviteDone,setInviteDone]=useState(false),[shareError,setShareError]=useState("");
 const course=courses.find(c=>c.id===active),day=snap?.day,lessons=course?.companion?.sections||[],lesson=lessons[day?.currentLesson||0]||{};
 const enrollment=school.enrollments.find((e:any)=>e.courseId===active);
 const state=day?.state,locked=state==="BREAK_LOCKED",handoff=state==="HUMAN_HANDOFF";
 const latest=[...messages].reverse().find(m=>m.role==="professor");
 const currentAttempts=(snap?.attempts||[]).filter((a:any)=>day?.activeWorkKind==="LESSON"?a.workKind==="LESSON"&&a.lessonIndex===day?.currentLesson:a.workKind===day?.activeWorkKind&&a.workKey===day?.activeWorkKey);
 const attempt=currentAttempts.at(-1),workKind=day?.activeWorkKind||"LESSON",hasWork=workKind!=="LESSON";
 const schedule=school.schedule||[],blocks=schedule.filter((b:any)=>b.courseId),currentBlock=schedule.find((b:any)=>b.status==="CURRENT"&&b.courseId===active)||blocks.find((b:any)=>b.courseId===active);
 const nextBlock=schedule.find((b:any)=>b.sequence>(currentBlock?.sequence||0));
 const remaining=Math.max(0,new Date(day?.breakEndsAt||0).getTime()-now),breakText=`${Math.floor(remaining/60000)}:${String(Math.floor(remaining/1000)%60).padStart(2,"0")}`;
 const totalAttempts=(snap?.attempts||[]).length;
 const tone=course?subjectColor(course):"#187b65";
 const activeTool=TOOLS.find(t=>t[0]===tool);
 const title=tool==="lesson"?(hasWork?day?.activeWorkTitle:lesson.title||"Your classroom"):activeTool?.[1]||({submissions:"Recent submissions",evidence:"Learning evidence",ledger:"Learning record"} as any)[tool];
 const caption=busy==="ASK_PROFESSOR"?"Professor is preparing your next step…":busy==="SUBMIT_ATTEMPT"?"I’m checking your reasoning against the companion.":locked?"Step away from the screen. Your place is saved; we’ll pick up when your break ends.":latest?.content||"Welcome back. Choose a course from your day, open your companion, or start with the check. I’ll work through it with you.";
 const saveKey=`classroom-${identity?.id||"anonymous"}`;

 useEffect(()=>{void load();const interval=setInterval(()=>setNow(Date.now()),1000);return()=>{clearInterval(interval);window.speechSynthesis?.cancel();stream.current?.getTracks().forEach(t=>t.stop())}},[]);
 useEffect(()=>{scroll.current?.scrollTo(0,0)},[tool,active,focusTab]);
 useEffect(()=>{const list=document.querySelector(".agenda-scroll") as HTMLElement|null;const row=list?.querySelector(".current") as HTMLElement|null;if(list&&row)list.scrollTop=Math.max(0,row.offsetTop-list.offsetTop-list.clientHeight/3)},[active,school.schoolDate,mobilePanel]);

 useEffect(()=>{setSavedNote(false)},[note]);
 useEffect(()=>{if(loaded&&identity?.id&&active){localStorage.setItem(`classroom-${identity.id}-draft-${active}`,JSON.stringify({draft,note,question}))}},[draft,note,question,active,loaded,identity?.id]);
 useEffect(()=>{if(tool!=="meeting"){stream.current?.getTracks().forEach(t=>t.stop());setCamera(false)}},[tool]);
 function restoreDraft(id:number,userId=identity?.id){try{const saved=JSON.parse(localStorage.getItem(`classroom-${userId}-draft-${id}`)||"{}");setDraft(saved.draft||"");setNote(saved.note||"");setQuestion(saved.question||"")}catch{setDraft("");setNote("");setQuestion("")}}

 // ---- BL-7 depth: the portal face's Learn APIs, consumed by the canvas.
 async function learnFetch(url:string,body?:any){
  let r:Response;
  try{r=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:undefined)}
  catch{throw new Error("The Learn service is starting up. Please wait a moment and try again.")}
  const j:any=await r.json().catch(()=>null);
  if(r.status===401)throw new Error("Sign in through your customer portal to open this part of your classroom.");
  if(!r.ok||!j)throw new Error(j?.error||"Request failed");
  return j;
 }
 async function loadDepth(key:"home"|"books"|"media"|"share"){
  setDepthBusy(key);setDepthError(e=>({...e,[key]:""}));
  try{
   const j=await learnFetch(key==="home"?"/api/customer/learn/home":`/api/customer/learn/sections?section=${key}`);
   if(key==="home")setLearnHome(j);else if(key==="books")setBooksData(j);else if(key==="media")setMediaData(j);else setShareData(j);
  }catch(e:any){setDepthError(prev=>({...prev,[key]:e.message}))}
  finally{setDepthBusy("")}
 }
 useEffect(()=>{if(tool==="progress"&&!learnHome)void loadDepth("home");if(tool==="books"&&!booksData)void loadDepth("books");if(tool==="media"&&!mediaData)void loadDepth("media");if(tool==="share"&&!shareData)void loadDepth("share")},[tool]);
 // Global search (§6.16.1.1.4): the same endpoint the portal shell uses —
 // published courses + lessons in enrolled courses, debounced.
 useEffect(()=>{if(search.trim().length<2){setGResults(null);return}const t=setTimeout(async()=>{try{const r=await fetch(`/api/customer/learn/search?q=${encodeURIComponent(search.trim())}`);const j=r.ok?await r.json():null;if(j&&!j.error)setGResults(j)}catch{}},250);return()=>clearTimeout(t)},[search]);
 const voiceSupported=typeof window!=="undefined"&&("SpeechRecognition" in window||"webkitSpeechRecognition" in window);
 function startVoice(){
  const w=window as any;const Ctor=w.SpeechRecognition||w.webkitSpeechRecognition;if(!Ctor)return;
  const rec=new Ctor();rec.lang="en-US";
  rec.onresult=(e:any)=>{const t=e.results?.[0]?.[0]?.transcript||"";if(t)setSearch(t)};
  rec.onend=()=>setListening(false);rec.onerror=()=>setListening(false);
  setListening(true);try{rec.start()}catch{setListening(false)}
 }
 function openGlobalCourse(gc:any){
  setSearch("");
  const enrolled=courses.find(c=>(c as any).uuid===gc.id);
  if(enrolled){void changeCourse(enrolled.id);return}
  const cat=catalog.find((c:any)=>c.uuid===gc.id);
  if(cat){void enrollIn(cat);return}
  setNotice(`"${gc.title}" is a published course — find it under My courses to enroll.`);navigate("courses");
 }
 function openGlobalLesson(gl:any){
  setSearch("");
  const enrolled=courses.find(c=>short(c)===gl.courseTitle);
  if(enrolled){void changeCourse(enrolled.id);return}
  setNotice(`That lesson is in ${gl.courseTitle||"a published course"} — enroll from My courses to open it here.`);navigate("courses");
 }
 async function sharePost(payload:any){return learnFetch("/api/customer/learn/sections",{section:"share",...payload})}
 async function createShareLink(){
  const [resourceType,resourceId]=shareResource.split(":");
  if(!resourceType||!resourceId){setShareError("Choose something to share first.");return}
  setDepthBusy("share-link");setShareError("");setCreatedLink("");setCopiedLink(false);
  try{const r=await sharePost({action:"create_link",resourceType,resourceId,expiresDays:shareExpiry==="never"?null:Number(shareExpiry)});if(r.url)setCreatedLink(r.url);await loadDepth("share")}
  catch{setShareError("That link could not be created. Please try again.")}finally{setDepthBusy("")}
 }
 async function createGroup(){
  if(!groupName.trim()){setShareError("Give the group a name first.");return}
  setDepthBusy("share-group");setShareError("");
  try{await sharePost({action:"create_group",name:groupName,description:groupDesc});setGroupName("");setGroupDesc("");await loadDepth("share")}
  catch{setShareError("That group could not be created. Please try again.")}finally{setDepthBusy("")}
 }
 async function loadContacts(){if(contacts!==null)return;try{const j=await learnFetch("/api/customer/learn/sections?section=messages");setContacts(j.contacts||[])}catch{setContacts([])}}
 async function sendInvite(){
  if(!inviteGroup||!inviteUser){setShareError("Choose a group and a person to invite.");return}
  setDepthBusy("share-invite");setShareError("");setInviteDone(false);
  try{await sharePost({action:"invite",groupId:inviteGroup,inviteeUserId:inviteUser});setInviteDone(true);await loadDepth("share")}
  catch{setShareError("That invite could not be sent. You can only invite your course contacts.")}finally{setDepthBusy("")}
 }
 async function addToLibrary(item:any){
  setAddingId(item.id);
  try{await learnFetch("/api/customer/learn/sections",{section:"books",action:"add_to_library",contentItemId:item.id});await loadDepth("books");setBookTab("library")}
  catch{setError("That book could not be added. Please try again.")}finally{setAddingId("")}
 }

 useEffect(()=>{if(!voice||!latest?.content||busy)return;readAloud(latest.content);return()=>window.speechSynthesis?.cancel()},[latest?.id,voice]);
 useEffect(()=>{if(identity?.id){try{setMeetingLinks(JSON.parse(localStorage.getItem(`${saveKey}-meetings`)||"{}"))}catch{}}},[identity?.id]);
 useEffect(()=>{let live=true;fetch("/api/customer/learn/ai-preferences").then(r=>r.ok?r.json():null).then(d=>{if(live&&d){setAiModels(Array.isArray(d.models)?d.models:[]);setAiModel(typeof d.selected==="string"?d.selected:"")}}).catch(()=>{});return()=>{live=false}},[]);
 async function markNotification(id:string){try{const sc=await api("/api/school",{action:"mark-notification-read",notificationId:id});setSchool(sc)}catch{}}
 async function saveDisplayName(){if(!displayName.trim())return;try{const sc=await api("/api/school",{action:"update-profile",preferredName:displayName.trim()});setSchool(sc);setIdentity((v:any)=>({...v,name:displayName.trim()}));setNotice("Your classroom name is saved.")}catch(e:any){setError(e.message)}}
 async function chooseAiModel(m:string){setAiModel(m);try{await fetch("/api/customer/learn/ai-preferences",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({model:m||null})})}catch{}}
 async function load(){
  try{const ir=await api("/api/identity");setIdentity(ir);setDisplayName(ir?.name||"");
   if(!ir.id){setLoaded(true);return}
   const [cr,wr,sr]=await Promise.all([api("/api/courses"),api("/api/workspace"),api("/api/school")]);
   setCourses(cr.courses||[]);setCatalog(cr.catalog||[]);setWs(wr);setSchool(sr);setIdentity(ir);
   const cached=Number(localStorage.getItem(`classroom-${ir.id}-course`));
   // A door that names its course wins the opening: the enroll flow
   // lands here with ?course=<lms uuid> so the canvas opens on the
   // course just enrolled in (Journey L11), ahead of the break/cache/
   // default picks below.
   const wantedUuid=new URLSearchParams(window.location.search).get("course");
   const wantedId=wantedUuid?(cr.courses||[]).find((c:any)=>c.uuid===wantedUuid)?.id:undefined;
   const id=wantedId||sr.breakCourseId|| (cr.courses.some((c:Course)=>c.id===cached)?cached:cr.courses.find((c:Course)=>/Biology/i.test(c.title))?.id||cr.courses[0]?.id);
   if(id){const d=await api(`/api/day?courseId=${id}`);setActive(id);setSnap(d.day);setMessages(d.messages||[]);restoreDraft(id,ir.id)}
   else if((cr.catalog||[]).length)setTool("courses");
  }catch(e:any){setError(e.message)}finally{setLoaded(true)}
 }
 async function refreshShared(){const [w,s]=await Promise.all([api("/api/workspace"),api("/api/school")]);setWs(w);setSchool(s)}
 async function changeCourse(id:number,block?:any){
  if(lock.current)return;
  if(locked){setError("Your break applies across the school day. Resume after the timer ends.");return}
  lock.current=true;setBusy("Changing course");setError("");
  try{
   let d=await api(`/api/day?courseId=${id}`);
   if(!d.day?.day||d.day.day.state==="CLOSED"){
    await api("/api/day",{courseId:id,command:"OPEN_DAY",mode:"SPRINT"});
    d=await api("/api/day",{courseId:id,command:"CHECK_IN",sentiment:"Ready"});
   }else if(d.day.day.state==="CHECK_IN")d=await api("/api/day",{courseId:id,command:"CHECK_IN",sentiment:"Ready"});
   if(block){setSchool(await api("/api/school",{action:"schedule-status",id:block.id,status:"CURRENT"}))}
   setActive(id);setSnap(d.day);setMessages(d.messages||[]);setTool("lesson");setFocusTab("learn");restoreDraft(id);setBookPage(d.day?.day?.currentLesson||0);setMobilePanel("work");
   window.speechSynthesis?.cancel();setSpeaking(false);localStorage.setItem(`${saveKey}-course`,String(id));
  }catch(e:any){setError(e.message)}finally{setBusy("");lock.current=false}
 }
 async function enrollIn(c:any){
  if(lock.current)return;lock.current=true;setBusy("Enrolling");setError("");
  try{
   const r=await fetch("/api/customer/learn",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({courseId:c.uuid})});
   const j=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(j.message||j.error||"Enrollment did not complete.");
   const cr=await api("/api/courses");setCourses(cr.courses||[]);setCatalog(cr.catalog||[]);
   const nc=(cr.courses||[]).find((x:any)=>x.uuid===c.uuid);
   setNotice("You're enrolled in "+(c.title||"your course")+".");
   if(nc){lock.current=false;await changeCourse(nc.id)}
  }catch(e:any){setError(e.message)}finally{setBusy("");lock.current=false}
 }
 async function cmd(command:string,extra:any={}){
  if(!course||lock.current)return false;lock.current=true;setBusy(command);setError("");
  try{
   const d=await api("/api/day",{courseId:active,command,...extra});
   setSnap(d.day);if(d.messages)setMessages(d.messages);
   if(command==="SUBMIT_ATTEMPT"){setDraft("");await refreshShared()}
   if(command==="START_ASSIGNMENT"){setTool("lesson");setFocusTab("check");setDraft("");await refreshShared()}
   if(command==="RAISE_HAND")setNotice("Hand raised. Your course, work, attempts and support request are in the co-host queue.");
   return true;
  }catch(e:any){setError(e.message);return false}finally{setBusy("");lock.current=false}
 }
 async function startWork(item:any){
  if(lock.current)return;
  if(locked){setError("Resume your school-day break first.");return}
  if(item.course.id!==active){await changeCourse(item.course.id)}
  lock.current=true;setBusy("Opening work");setError("");
  try{
   let d=await api(`/api/day?courseId=${item.course.id}`);
   if(!d.day?.day||d.day.day.state==="CLOSED"){
     await api("/api/day",{courseId:item.course.id,command:"OPEN_DAY",mode:"SPRINT"});
     await api("/api/day",{courseId:item.course.id,command:"CHECK_IN",sentiment:"Ready"});
     d=await api(`/api/day?courseId=${item.course.id}`);
   }
   if(!d.day?.day||d.day.day.state==="CLOSED")await api("/api/day",{courseId:item.course.id,command:"OPEN_DAY",mode:"SPRINT"});
   const r=await api("/api/day",{courseId:item.course.id,command:"START_ASSIGNMENT",assignmentKey:item.key});
   setActive(item.course.id);setSnap(r.day);setMessages(r.messages||[]);setTool("lesson");setFocusTab("check");setDraft("");setMobilePanel("work");await refreshShared();
  }catch(e:any){setError(e.message)}finally{setBusy("");lock.current=false}
 }
 async function write(body:any){try{setWs(await api("/api/workspace",body));return true}catch(e:any){setError(e.message);return false}}
 async function saveNote(){if(!note.trim())return;if(await write({action:"save-note",courseId:active,title:lesson.title||short(course),body:note,visibility:shareNote?"cohort":"private"})){setNote("");setSavedNote(true);setShareNote(false)}}
 async function upload(file:File){try{const form=new FormData();form.set("file",file);form.set("courseId",String(active));const r=await fetch("/api/workspace",{method:"POST",body:form});const j=await r.json();if(!r.ok)throw Error(j.error);setWs(j);setNotice(`${file.name} saved.`)}catch(e:any){setError(e.message)}}
 function readAloud(text:string){if(!("speechSynthesis"in window)){setError("Read aloud is not supported in this browser.");return}window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text.replace(/[*#]/g,""));u.rate=.98;u.onstart=()=>setSpeaking(true);u.onend=()=>setSpeaking(false);u.onerror=()=>setSpeaking(false);window.speechSynthesis.speak(u)}
 async function ask(){if(question.trim()&&await cmd("ASK_PROFESSOR",{message:question.trim()}))setQuestion("")}
 function navigate(t:Tool){setTool(t);setSearch("");setMobilePanel("work");setCohost(false)}
 async function onBlock(b:any){if(b.courseId)await changeCourse(b.courseId,b);else if(b.blockType==="BREAK"||b.blockType==="LUNCH"){await cmd("TAKE_BREAK");setTool("lesson")}else navigate(b.blockType==="MEETING"?"meeting":"calendar")}
 async function openCohost(){try{const r=await api("/api/classroom");setClassrooms(r.classrooms||[]);setCohost(true)}catch(e:any){setError(e.message)}}
 async function cohostAction(c:any,q:any,command:string){try{const r=await api("/api/classroom",{command,dayId:c.day.id,courseId:c.day.courseId,queueId:q.id,resolution});setClassrooms(r.classrooms);const d=await api(`/api/day?courseId=${active}`);setSnap(d.day);setResolution("")}catch(e:any){setError(e.message)}}
 async function cameraPreview(){if(camera){stream.current?.getTracks().forEach(t=>t.stop());setCamera(false);return}try{const media=await navigator.mediaDevices.getUserMedia({video:true,audio:false});stream.current=media;setCamera(true);setCameraError("");setTimeout(()=>{if(video.current){video.current.srcObject=media;void video.current.play()}},50)}catch{setCameraError("Camera permission is unavailable. No video is being transmitted.")}}
 function storeMeeting(id:string){try{const u=new URL(meetingLink);if(u.protocol!=="https:")throw Error();const links={...meetingLinks,[id]:u.href};setMeetingLinks(links);localStorage.setItem(`${saveKey}-meetings`,JSON.stringify(links));setMeetingLink("")}catch{setError("Enter a valid HTTPS meeting link.")}}
 const filteredCourses=courses.filter(c=>c.title.toLowerCase().includes(search.toLowerCase()));
 const allItems=courses.flatMap(workItems);
 const searchItems=search?allItems.filter(i=>i.title.toLowerCase().includes(search.toLowerCase())).slice(0,5):[];

 function LessonView(){
  if(!course)return <Empty title={loaded?"No enrolled courses":"Opening your classroom…"}>Your courses and companions appear here after you sign in through the app.</Empty>;
  if(!day||state==="CHECK_IN")return <div className="welcome"><span className="eyebrow">READY WHEN YOU ARE</span><h2>{short(course)} starts here.</h2><p>{course.companion.overview}</p><button className="primary" disabled={!!busy} onClick={()=>changeCourse(active)}><Play size={16}/> Begin this course block</button></div>;
  if(locked)return <div className="break-screen"><Pause size={36}/><span className="eyebrow">A MOMENT AWAY</span><h2>Your mind needs room, too.</h2><strong>{breakText}</strong><p>Stand up. Look away from the screen. Get some water.<br/>Your lesson and work are saved.</p><button className="primary" disabled={remaining>0||!!busy} onClick={()=>cmd("END_BREAK")}>Resume classroom</button></div>;
  if(state==="CLOSED")return <div className="welcome"><span className="eyebrow">COURSE BLOCK COMPLETE</span><h2>Here’s what you’re taking with you.</h2><p>{day.recap}</p><h3>Independent practice</h3><p>{day.homework}</p><h3>Next time</h3><p>{day.forecast}</p><button className="primary" onClick={()=>navigate("calendar")}>See the rest of your day <ArrowRight size={16}/></button></div>;
  if(handoff)return <div className="welcome"><Hand size={32}/><span className="eyebrow">HAND RAISED</span><h2>You don’t have to start over.</h2><p>Your current work, attempts and questions are saved in the co-host queue. No human has joined yet.</p><div className="callout"><b>{day.currentItem}</b><p>{snap?.queue?.find((q:any)=>q.status==="OPEN")?.reason||"Help requested"}</p></div><button className="secondary" onClick={()=>cmd("RESUME_WITH_PROFESSOR")}>Continue with Professor</button></div>;
  return <>
   <div className="lesson-tabs" role="tablist" aria-label="Lesson view">{(["learn","check","overview"] as const).map(t=><button key={t} role="tab" aria-selected={focusTab===t} className={focusTab===t?"selected":""} onClick={()=>setFocusTab(t)}>{t==="learn"?"Lesson":t==="check"?(hasWork?workKind==="QUIZ"?"Active quiz":"Active assignment":"Quick check"):"Lesson overview"}</button>)}<button className="read-aloud" onClick={()=>readAloud(lesson.lesson||day.currentItem)}><Volume2 size={14}/> Read aloud</button></div>
   {focusTab==="overview"?<div className="lesson-overview"><span className="eyebrow">THE PATH THROUGH {short(course).toUpperCase()}</span><p>{course.companion.overview}</p><ol>{lessons.map((s:any,i:number)=><li key={i} className={i===day.currentLesson?"current":""}><span>{String(i+1).padStart(2,"0")}</span><div><b>{s.title}</b><p>{s.lesson}</p><small>{i===day.currentLesson?"In progress":i<day.currentLesson?"Previously visited":"Ahead"}</small></div><button aria-label={`Read ${s.title}`} onClick={()=>{setBookPage(i);navigate("companion")}}><BookOpen size={18}/></button></li>)}</ol></div>:<>
    {focusTab==="learn"&&!hasWork&&<div className="lesson-content">
     <div className="lesson-intro"><div><span className="eyebrow">THE IDEA</span><h2>{lesson.title}</h2><p>{lesson.lesson}</p><div className="example"><span>IN PRACTICE</span><p>{lesson.workedExample}</p></div></div><ConceptDiagram course={course} index={day.currentLesson}/></div>
     <div className="source-line"><BookOpen size={14}/><span>Companion · Chapter {day.currentLesson+1}</span><button onClick={()=>{setBookPage(day.currentLesson);navigate("companion")}}>Open reading <ArrowUpRight size={13}/></button></div>
    </div>}
    <div className="check-surface" data-testid="check-surface">
     <div className="section-label"><span><HelpCircle size={15}/> {hasWork?(workKind==="QUIZ"?"FORMATIVE QUIZ":"ASSIGNMENT"):"YOUR TURN"}</span><small>{currentAttempts.length} recorded attempt{currentAttempts.length!==1?"s":""}</small></div>
     <h3>{day.currentItem}</h3>
     {attempt&&<div className={`feedback ${attempt.passed?"success":""}`}><b>{attempt.passed?(hasWork?"Submitted · awaiting review":"Reasoning accepted · formative"):({REFRAME:"Let’s reframe this",CITED_NUDGE:"Look back at the companion",RETEACH:"Try another approach",REPRESENT:"A parallel question"} as any)[state]||"Keep working"}</b><p>{attempt.feedback}</p></div>}
     {state==="TEACHING"?<button className="primary" disabled={!!busy} onClick={()=>cmd(hasWork?"RETURN_TO_LESSON":"ADVANCE")}><Check size={16}/>{hasWork?"Return to lesson":"Continue to next lesson"}<ArrowRight size={16}/></button>:<form onSubmit={e=>{e.preventDefault();void cmd("SUBMIT_ATTEMPT",{response:draft})}}><textarea aria-label="Your reasoning" placeholder="Explain your thinking. Professor will work with your reasoning." value={draft} onChange={e=>setDraft(e.target.value)} rows={3}/><div className="answer-actions"><button type="button" className="text-button" disabled={!!busy} onClick={()=>cmd("ASK_PROFESSOR",{message:"Reframe the current task. Give me one starting point, not the answer."})}>I need a different explanation</button><button className="primary" disabled={!!busy||!draft.trim()}>{busy==="SUBMIT_ATTEMPT"?"Reviewing…":"Check my thinking"}<ArrowRight size={15}/></button></div></form>}
    </div>
   </>}
  </>;
 }

 function Center(){
  if(cohost)return <><div className="surface-title"><span className="eyebrow">CO-HOST REVIEW · DEMONSTRATION ROLE</span><h2>Intervention queue</h2><p>These are this signed-in user’s classroom records, not a enrolled learners.</p></div><div className="surface-padding">{classrooms.flatMap(c=>(c.queue||[]).filter((q:any)=>q.status==="OPEN").map((q:any)=><article className="intervention" key={q.id}><small>{short({title:c.courseTitle})} · {q.status}</small><h3>{q.reason}</h3><p>{q.context?.item}</p><details><summary>Review attempts and context</summary><pre>{JSON.stringify(q.context,null,2)}</pre></details><textarea aria-label="Intervention resolution" value={resolution} onChange={e=>setResolution(e.target.value)} placeholder="Describe the support provided."/><div className="row"><button className="secondary" onClick={()=>cohostAction(c,q,"CHECK_IN")}>Check in</button><button className="primary" disabled={!resolution.trim()} onClick={()=>cohostAction(c,q,"RESOLVE_AND_CHECK_OUT")}>Resolve & return to Professor</button></div></article>))}{!classrooms.some(c=>c.queue?.some((q:any)=>q.status==="OPEN"))&&<Empty title="No open hands">Requests will appear here with their instructional context.</Empty>}<button className="text-button" onClick={()=>setCohost(false)}>Return to learning</button></div></>;
  if(tool==="lesson")return LessonView();
  if(tool==="courses")return <div className="surface-padding"><div className="intro-row"><div><span className="eyebrow">ONE SCHOOL DAY, MANY STARTING POINTS</span><h2>Your courses</h2><p>Each subject keeps its own place, companion and learning record.</p></div><span className="pill">{courses.length} enrolled</span></div><p className="demo-note">Sample enrollment levels and support targets — not measured diagnoses.</p><div className="course-list">{courses.map(c=>{const e=school.enrollments.find((x:any)=>x.courseId===c.id);return <button key={c.id} className={active===c.id?"active":""} onClick={()=>changeCourse(c.id)} disabled={!!busy||locked}><span className="subject-icon" style={{color:subjectColor(c),background:subjectColor(c)+"12"}}><BookOpen size={23}/></span><span><b>{short(c)}</b><small>{c.companion?.sections?.length||0} lessons · Grade {c.grade}</small><em>{e?.deficiencyFocus||"No support target recorded"}</em></span><span className="course-level">{e?.level||"Not assessed"}<small>{c.id===active?"Current course":"Open course"} <ArrowRight size={13}/></small></span></button>})}</div>{catalog.length>0&&<><h3>Start learning</h3><p className="subtle">Published programs, ready when you are — enrolling opens the course right here in your classroom.</p><div className="course-list">{catalog.map((c:any)=><button key={c.uuid} onClick={()=>enrollIn(c)} disabled={!!busy||locked||!c.enrollable}><span className="subject-icon" style={{color:subjectColor(c),background:subjectColor(c)+"12"}}><BookOpen size={23}/></span><span><b>{short(c)}</b><small>{c.modules||0} modules · {c.grade||"Program"}</small><em>{c.enrollable?"Enrollment open":"Curriculum publishing soon"}{Array.isArray(c.authors)&&c.authors.length>0?` · Taught by ${c.authors.map((a:any)=>a.name||"Instructor").join(", ")}`:""}</em></span><span className="course-level">Start<small>Enroll &amp; open <ArrowRight size={13}/></small></span></button>)}</div></>}<CourseBuilder onCreated={async c=>{setCourses(v=>[...v,c]);await refreshShared();setNotice("Companion saved. Open the course when you are ready.");}}/></div>;
  if(tool==="companion"){const s=lessons[bookPage]||lessons[0];return <div className="book-layout"><nav aria-label="Companion chapters"><span className="eyebrow">CONTENTS</span>{lessons.map((s:any,i:number)=><button className={i===bookPage?"selected":""} onClick={()=>setBookPage(i)} key={i}><span>{i+1}</span>{s.title}</button>)}</nav><article className="reading"><span className="eyebrow">COURSE COMPANION · {bookPage+1} / {lessons.length}</span><h2>{s?.title||course?.title}</h2><p className="lead-reading">{s?.lesson}</p><h3>A worked example</h3><blockquote>{s?.workedExample}</blockquote><h3>Think about it</h3>{s?.checks?.map((q:string,i:number)=><p key={i}><b>{i+1}.</b> {q}</p>)}<div className="row"><button className="secondary" disabled={bookPage===0} onClick={()=>setBookPage(v=>v-1)}><ArrowLeft size={15}/> Previous</button><button className="secondary" disabled={bookPage>=lessons.length-1} onClick={()=>setBookPage(v=>v+1)}>Next chapter <ArrowRight size={15}/></button></div><div className="source-disclosure"><b>Source and review status</b><p>{course?.companion?.alignment?.note||"This generated companion needs curriculum review before classroom use."}</p>{course?.companion?.sources?.map((s:string,i:number)=><small key={i}>{s}</small>)}</div></article></div>}
  if(tool==="assignments"||tool==="quizzes"){const items=(allWork?allItems:allItems.filter(i=>i.course.id===active)).filter(i=>tool==="quizzes"?i.kind==="Quiz":i.kind!=="Quiz");return <><div className="list-toolbar"><span>{items.length} {tool} across {allWork?"your school":"this course"}</span><select aria-label="Work scope" value={allWork?"all":"current"} onChange={e=>setAllWork(e.target.value==="all")}><option value="all">All enrolled courses</option><option value="current">Current course</option></select></div><div className="work-list">{items.map(i=>{const status=ws.assignments.find((s:any)=>s.courseId===i.course.id&&s.assignmentKey===i.key)?.status||"Not started";return <div className="work-row" key={i.course.id+i.key}><span className="work-marker" style={{background:subjectColor(i.course)}}/><div><small>{short(i.course)} · {i.kind}</small><b>{i.title}</b></div><span className={`status ${status==="Submitted"?"good":""}`}>{status}</span><button className="secondary" disabled={!!busy||locked} onClick={()=>startWork(i)}>{status==="Submitted"?"Review again":"Open"}<ArrowRight size={13}/></button></div>})}</div></>}
  if(tool==="submissions")return <div className="surface-padding"><p className="subtle">Saved submissions from all your courses. Submission is not a grade.</p>{school.submissions.length?school.submissions.map((s:any)=><div className="work-row" key={`${s.courseId}-${s.assignmentKey}`}><FileText size={20}/><div><small>{short({title:s.courseTitle})} · {s.kind}</small><b>{s.title}</b></div><span className="status good">{s.status}</span></div>):<Empty title="Your next submission starts here">Complete an assignment or quiz with Professor.</Empty>}</div>;
  if(tool==="grades")return <div className="surface-padding"><div className="grade-table"><div className="grade-row grade-head"><span>Work & course</span><span>Score</span><span>Status</span></div>{school.grades.map((g:any)=><div className="grade-row" key={g.id}><div><b>{g.title}</b><small>{short({title:g.courseTitle})} · {g.category}</small><p>{g.feedback}</p></div><strong>{g.score===null?"—":`${g.score}/${g.possible}`}</strong><span className="status">{g.status.replaceAll("_"," ").toLowerCase()}</span></div>)}</div></div>;
  if(tool==="resources")return <div className="surface-padding"><h2>On your desk</h2><p className="subtle">Companions and saved files. No invented library titles.</p>{courses.map(c=><button className="resource-row" key={c.id} onClick={async()=>{if(c.id!==active)await changeCourse(c.id);setBookPage(0);navigate("companion")}}><span className="book-spine" style={{background:subjectColor(c)}}><BookOpen size={21}/></span><div><b>{c.title}</b><small>Course companion · {c.companion.sections?.length} chapters</small></div><ArrowUpRight size={17}/></button>)}{ws.files.map((f:any)=><a className="resource-row" key={f.id} href={`/api/workspace/files/${f.id}`} target="_blank" rel="noreferrer"><FileText size={23}/><div><b>{f.name}</b><small>Uploaded file</small></div><ArrowUpRight size={17}/></a>)}</div>;
  if(tool==="calendar")return <div className="surface-padding"><div className="intro-row"><div><span className="eyebrow">SCHOOL DAY</span><h2>{school.schoolDate||"Your calendar"}</h2></div><span className="pill">Schedule & events</span></div><div className="calendar-list">{schedule.map((b:any)=><button disabled={!!busy} key={b.id} onClick={()=>onBlock(b)} className={b.status==="CURRENT"?"current":""}><time>{clock(b.startsAt)}<small>{clock(b.endsAt)}</small></time><span className="calendar-line"/><div><b>{b.title}</b><small>{b.deficiencyFocus||b.blockType.toLowerCase().replaceAll("_"," ")}</small></div><ArrowRight size={15}/></button>)}</div><h3>Your events</h3>{ws.events.map((e:any)=><p className="event-row" key={e.id}><CalendarDays size={15}/><span>{e.title}</span><small>{new Date(e.startsAt).toLocaleString()}</small></p>)}<EventForm save={write} courseId={active}/></div>;
  if(tool==="alerts")return <div className="surface-padding"><span className="eyebrow">STAY IN THE LOOP</span><h2>Notifications</h2><p className="subtle">Announcements and updates sent to you in the Learning Center. Mark them read as you go.</p><div className="inbox-list">{(school.notifications||[]).length?(school.notifications||[]).map((n:any)=><article key={n.id} className={n.isRead?"":"unread"}><p>{n.body}</p><time>{new Date(n.createdAt).toLocaleString()}</time>{!n.isRead&&<button className="text-button" onClick={()=>markNotification(n.id)}>Mark read</button>}</article>):<Empty title="No notifications yet">When your instructors or the platform send you something, it will land here.</Empty>}</div></div>;
  if(tool==="settings")return <div className="surface-padding"><span className="eyebrow">YOUR CLASSROOM, YOUR WAY</span><h2>Settings</h2><div className="settings-block"><h3>Your classroom name</h3><p className="subtle">The name your classroom shows — on the nameplate, your work and your messages.</p><div className="row"><input aria-label="Preferred name" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Your name"/><button className="primary" disabled={!displayName.trim()} onClick={saveDisplayName}>Save name</button></div></div><div className="settings-block"><h3>AI tutor model</h3><p className="subtle">Choose the model Professor answers with, or leave it on automatic. <span className="pill">Powered by AI</span></p><select aria-label="Tutor model" value={aiModel} onChange={e=>chooseAiModel(e.target.value)}><option value="">Automatic (recommended)</option>{aiModels.map((m:string)=><option key={m} value={m}>{m}</option>)}</select><p className="subtle">What Pawzsly may do for you is set in <a href="/customer/learn/notebook">your notebook's AI settings</a> or <a href="/customer/profile/ai-preferences">Profile → Pawzsly &amp; AI</a>.</p></div><div className="settings-block"><h3>Learning record</h3><p className="subtle">Your full portal — grades, books, files, calendar and messages — lives in the <a href="/customer/learn">Learning Center</a>.</p></div></div>;
  if(tool==="inbox")return <div className="surface-padding"><p className="subtle">Classroom messages are saved in this workspace. External delivery is not connected.</p><div className="inbox-list">{ws.messages.length?ws.messages.map((m:any)=><article key={m.id}><div className="row"><span className="person-small">{m.sender?.[0]||"U"}</span><b>{m.sender}</b><small>to {m.recipient}</small></div><p>{m.content}</p><time>{new Date(m.createdAt).toLocaleString()}</time></article>):<Empty title="No messages yet">Your classroom correspondence will stay here.</Empty>}</div><form className="message-compose" onSubmit={async e=>{e.preventDefault();if(await write({action:"message",sender:identity?.name||"Learner",recipient:"Classroom co-host",content:messageDraft}))setMessageDraft("")}}><label>Message your co-host</label><textarea aria-label="Message to co-host" placeholder="Write your message…" value={messageDraft} onChange={e=>setMessageDraft(e.target.value)}/><button className="primary" disabled={!messageDraft.trim()}>Save message <Send size={14}/></button></form></div>;
  if(tool==="notes"){const courseNotes=ws.notes.filter((n:any)=>n.courseId===active);const shown=notesTab==="mine"?courseNotes.filter((n:any)=>n.mine!==false):courseNotes;return <div className="surface-padding"><span className="eyebrow">YOUR THINKING, KEPT TOGETHER</span><h2>Notebook</h2><div className="notebook"><small>{short(course)} / {lesson.title}</small><textarea aria-label="Notebook entry" placeholder="Start with an idea, a question, or something you want to remember…" value={note} onChange={e=>setNote(e.target.value)}/><label className="share-toggle"><input type="checkbox" checked={shareNote} onChange={e=>setShareNote(e.target.checked)}/> Share with my cohort</label><button className="primary" onClick={saveNote} disabled={!note.trim()}><Check size={15}/> Save note</button></div><div className="row tabs-row" role="tablist" aria-label="Notes views"><button role="tab" aria-selected={notesTab==="all"} className={notesTab==="all"?"chip active":"chip"} onClick={()=>setNotesTab("all")}>All notes</button><button role="tab" aria-selected={notesTab==="mine"} className={notesTab==="mine"?"chip active":"chip"} onClick={()=>setNotesTab("mine")}>My notes</button></div><h3>{notesTab==="all"?"All notes":"My notes"}</h3>{shown.length?shown.map((n:any)=><article className="saved-note" key={n.id}><b>{n.title}</b><p>{n.body}</p><small>{new Date(n.updatedAt).toLocaleDateString()}{n.shared?` · Shared by ${n.authorName||"a cohort member"}`:n.visibility==="cohort"?" · Shared with your cohort":""}</small></article>):<Empty title="No notes here yet">{notesTab==="all"?"Notes you share with your cohort — and theirs — will appear here.":"Your notes for this course will appear here."}</Empty>}</div>;}
  if(tool==="files")return <div className="surface-padding"><div className="upload-zone"><Upload size={28}/><h3>Bring your work into the room.</h3><p>PDF, documents, images and other files · up to 10 MB</p><label className="primary">Choose a file<input type="file" aria-label="Upload file" hidden onChange={e=>{if(e.target.files?.[0])void upload(e.target.files[0])}}/></label></div>{ws.files.map((f:any)=><a className="resource-row" key={f.id} href={`/api/workspace/files/${f.id}`} download><FileText size={20}/><div><b>{f.name}</b><small>{f.mime} · {Math.ceil((f.size||0)/1024)} KB</small></div><ArrowUpRight size={16}/></a>)}</div>;
  if(tool==="evidence"||tool==="ledger")return <div className="surface-padding"><p className="demo-note">AI-accepted reasoning is formative evidence, not certified mastery.</p>{(snap?.attempts||[]).slice().reverse().map((a:any)=><article className="evidence-entry" key={a.id}><span className={`status ${a.passed?"good":""}`}>{a.workKind} · {a.passed?"Accepted":"Needs work"}</span><h3>{a.item}</h3><blockquote>{a.response}</blockquote><p>{a.feedback}</p><small>{new Date(a.createdAt).toLocaleString()}</small></article>)}{tool==="ledger"&&(snap?.events||[]).slice().reverse().map((e:any)=><div className="ledger-event" key={e.id}><Clock3 size={14}/><b>{e.eventType.replaceAll("_"," ").toLowerCase()}</b><time>{clock(e.createdAt)}</time></div>)}{!totalAttempts&&<Empty title="Evidence grows from your work">Attempts and feedback will appear here—not completion counters.</Empty>}</div>;
  if(tool==="progress"){
   if(depthError.home)return <div className="surface-padding"><Empty title="Your progress could not be loaded">{depthError.home}</Empty><button className="secondary" onClick={()=>loadDepth("home")}>Try again</button></div>;
   if(!learnHome)return <div className="surface-padding"><Empty title="Loading your progress…">Badges, points, streaks and mastery from your learning record.</Empty></div>;
   const h=learnHome,streakTop=(h.streaks||[]).reduce((a:number,s:any)=>Math.max(a,s.currentStreakDays||0),0),streakLong=(h.streaks||[]).reduce((a:number,s:any)=>Math.max(a,s.longestStreakDays||0),0);
   return <div className="surface-padding">
    <div className="stat-cards">
     <div className="stat-card"><small>Points</small><b>{h.points?h.points.totalPoints:"—"}</b><span>{h.points?`${h.points.pointsThisWeek} this week · ${h.points.pointsThisMonth} this month`:"No points recorded yet"}</span></div>
     <div className="stat-card"><small><Flame size={11}/> Streak</small><b>{(h.streaks||[]).length?`${streakTop} day${streakTop===1?"":"s"}`:"—"}</b><span>{(h.streaks||[]).length?`Longest streak ${streakLong} days`:"No streak yet — today can start one"}</span></div>
     <div className="stat-card"><small>Momentum</small><b>{(h.streaks||[]).length?`${streakTop} day streak`:"—"}</b><span>{h.points?`${h.points.pointsThisWeek} points this week`:"Momentum derives from your streak and this week's points"}</span></div>
     <div className="stat-card"><small>Confidence</small><b>{h.confidence?Number(h.confidence.averageScore).toFixed(2):"—"}</b><span>{h.confidence?`${h.confidence.assessmentsCount} AI competency assessment${h.confidence.assessmentsCount===1?"":"s"} · latest level ${h.confidence.latestLevel||"—"}`:"No competency assessments yet"}</span></div>
    </div>
    <h3>Mastery</h3>
    {h.mastery?<><p className="subtle">Average {h.mastery.averagePercentage}% across {h.mastery.skillsTracked} skills · {h.mastery.signedOffCount} signed off{h.mastery.topSkill?` · strongest: ${h.mastery.topSkill.name} (${h.mastery.topSkill.progressPercentage}%)`:""}</p>{(h.skillProgress||[]).map((s:any)=><div className="work-row" key={s.id}><div><b>{s.skillName||"Skill"}</b><small>{s.competencyLevel||"In progress"}{s.isSignedOff?" · Signed off":""} · {s.assessmentCount} assessment{s.assessmentCount===1?"":"s"}</small></div><div className="progress-track"><div className="progress-fill" style={{width:`${Math.min(100,Math.max(0,s.progressPercentage||0))}%`}}/></div><span className="status">{Math.round(s.progressPercentage||0)}%</span></div>)}</>:<p className="subtle">No skill progress recorded yet. Assessed work in your courses builds your mastery here.</p>}
    <h3>Achievement badges</h3>
    {(h.badges||[]).length?<div className="badge-grid">{h.badges.map((b:any)=><div className="badge-card" key={b.id}>{b.iconUrl?<img src={b.iconUrl} alt=""/>:<Award size={26}/>}<b>{b.name||"Badge"}</b><small>{b.badgeType||"Achievement"}{b.pointsValue?` · ${b.pointsValue} pts`:""}</small><small>{b.awardedAt?new Date(b.awardedAt).toLocaleDateString():""}</small></div>)}</div>:<Empty title="No badges yet">Badges you earn in your courses will be displayed here.</Empty>}
    {(h.pointTransactions||[]).length>0&&<><h3>Recent points</h3>{h.pointTransactions.slice(0,8).map((t:any)=><div className="work-row" key={t.id}><div><b>{t.reason||"Points earned"}</b><small>{t.sourceType||""}{t.createdAt?` · ${new Date(t.createdAt).toLocaleDateString()}`:""}</small></div><span className="status good">+{t.points}</span></div>)}</>}
   </div>;
  }
  if(tool==="books"){
   if(depthError.books)return <div className="surface-padding"><Empty title="Your books could not be loaded">{depthError.books}</Empty><button className="secondary" onClick={()=>loadDepth("books")}>Try again</button></div>;
   if(!booksData)return <div className="surface-padding"><Empty title="Opening your books…">Reading lists, reading progress and the library from your learning record.</Empty></div>;
   const b=booksData,progress=b.readingProgress||[],inProg=progress.filter((p:any)=>!p.completedAt&&p.readingStatus!=="completed"),fin=progress.filter((p:any)=>p.completedAt||p.readingStatus==="completed");
   const vals=progress.map((p:any)=>p.progressPercentage).filter((v:any)=>v!=null),overall=vals.length?Math.round(vals.reduce((a:number,v:number)=>a+v,0)/vals.length):null;
   const lists=b.readingLists||[],libItems=b.libraryItems||[];
   const bookCard=(p:any)=><div className="work-row" key={p.id}><span className="book-tile" style={{background:tone}}>{(p.itemTitle||"R").charAt(0).toUpperCase()}</span><div><b>{p.itemTitle||"Reading in progress"}</b><small>{p.itemType?`${p.itemType.replaceAll("_"," ")} · `:""}{p.courseTitle||""}{p.currentSection?` · ${p.currentSection}`:""}</small><small>{p.currentPage!=null&&p.totalPages!=null?`Page ${p.currentPage} of ${p.totalPages}`:p.currentPage!=null?`Page ${p.currentPage}`:""}{p.lastReadAt?` · Last read ${new Date(p.lastReadAt).toLocaleDateString()}`:""}</small>{p.progressPercentage!=null&&<div className="progress-line"><div className="progress-track"><div className="progress-fill" style={{width:`${Math.min(100,Math.max(0,p.progressPercentage))}%`}}/></div><span>{Math.round(p.progressPercentage)}%</span></div>}</div>{p.contentItemId&&<button className="secondary" onClick={()=>{setHighlightId(p.contentItemId);setBookTab("library")}}>Continue</button>}</div>;
   return <div className="surface-padding">
    <div className="stat-cards">
     <div className="stat-card"><small>Reading progress</small><b>{overall==null?"—":`${overall}%`}</b><span>Across everything you&apos;re reading</span></div>
     <div className="stat-card"><small>Books read</small><b>{fin.length}</b><span>Finished reads</span></div>
     <div className="stat-card"><small>Hours this month</small><b>{b.hoursThisMonth??0}</b><span>Time spent reading</span></div>
    </div>
    <div className="depth-tabs" role="tablist" aria-label="Books views">{([["continue",`Continue reading (${inProg.length})`],["finished",`Finished (${fin.length})`],["library","My library"],["add","Add to library"]] as const).map(([k,label])=><button key={k} role="tab" aria-selected={bookTab===k} className={bookTab===k?"selected":""} onClick={()=>setBookTab(k)}>{label}</button>)}</div>
    {bookTab==="continue"&&(inProg.length?inProg.map(bookCard):<Empty title="Nothing in progress">You don&apos;t have any reading under way. Add a book from the library and it will show up here as you read.</Empty>)}
    {bookTab==="finished"&&(fin.length?fin.map((p:any)=><div className="work-row" key={p.id}><span className="book-tile" style={{background:tone}}>{(p.itemTitle||"B").charAt(0).toUpperCase()}</span><div><b>{p.itemTitle||"Finished read"}</b><small>{p.courseTitle?`${p.courseTitle} · `:""}{p.completedAt?`Finished ${new Date(p.completedAt).toLocaleDateString()}`:"Finished"}</small></div><CheckCheck size={18}/></div>):<Empty title="No finished reads yet">Books you finish will be listed here.</Empty>)}
    {bookTab==="library"&&(lists.length?lists.map((l:any)=><div key={l.id}><h3>{l.title}</h3>{l.description&&<p className="subtle">{l.description}</p>}{(l.items||[]).length?(l.items||[]).map((i:any)=><div className={`work-row${i.contentItemId&&i.contentItemId===highlightId?" highlight":""}`} key={i.id}><span className="book-tile" style={{background:tone}}>{(i.title||"B").charAt(0).toUpperCase()}</span><div><b>{i.title||"Untitled item"}</b>{i.itemType&&<small>{i.itemType.replaceAll("_"," ")}</small>}</div></div>):<p className="subtle">This list is empty.</p>}</div>):<Empty title="Your library is empty">You haven&apos;t saved any reading lists yet. Add a book from the library and your shelf will start here.</Empty>)}
    {bookTab==="add"&&(libItems.length?libItems.map((item:any)=><div className="work-row" key={item.id}>{item.coverUrl?<img className="book-cover" src={item.coverUrl} alt=""/>:<span className="book-tile" style={{background:tone}}>{(item.title||"B").charAt(0).toUpperCase()}</span>}<div><b>{item.title}</b><small>{item.author||""}{item.itemType?`${item.author?" · ":""}${item.itemType.replaceAll("_"," ")}`:""}</small></div><button className="secondary" disabled={addingId===item.id} onClick={()=>addToLibrary(item)}>{addingId===item.id?"Adding…":"Add to library"}</button></div>):<Empty title="Nothing to add right now">Every library book is already on your lists, or the school hasn&apos;t stocked the library yet.</Empty>)}
   </div>;
  }
  if(tool==="media"){
   if(depthError.media)return <div className="surface-padding"><Empty title="Media could not be loaded">{depthError.media}</Empty><button className="secondary" onClick={()=>loadDepth("media")}>Try again</button></div>;
   if(!mediaData)return <div className="surface-padding"><Empty title="Opening media…">Published course media from your school.</Empty></div>;
   const rows=mediaData.media||[];
   const kindOf=(x:any)=>{const t=(x.assetType||"").toLowerCase(),mime=(x.mimeType||"").toLowerCase();if(t.includes("video")||mime.startsWith("video/"))return "video";if(t.includes("audio")||t.includes("podcast")||mime.startsWith("audio/"))return "audio";if(t.includes("image")||t.includes("diagram")||mime.startsWith("image/"))return "image";return "other"};
   const counts:Record<string,number>={video:0,audio:0,image:0,other:0};rows.forEach((x:any)=>{counts[kindOf(x)]++});
   const visible=mediaFilter==="all"?rows:rows.filter((x:any)=>kindOf(x)===mediaFilter);
   if(!rows.length)return <div className="surface-padding"><Empty title="No media published">Your school hasn&apos;t published any media yet. Videos, audio, and diagrams from your courses will appear here.</Empty></div>;
   return <div className="surface-padding">
    <p className="subtle">Published course media — lessons on video and audio, diagrams, and more. Upload is a school-side action in this data model, so nothing here pretends otherwise.</p>
    <div className="depth-tabs" role="tablist" aria-label="Media filters">{([["all",`All (${rows.length})`],["video",`Video (${counts.video})`],["audio",`Audio (${counts.audio})`],["image",`Images (${counts.image})`],["other",`Other (${counts.other})`]] as const).map(([k,label])=><button key={k} role="tab" aria-selected={mediaFilter===k} className={mediaFilter===k?"selected":""} onClick={()=>setMediaFilter(k)}>{label}</button>)}</div>
    {visible.length?<div className="media-grid">{visible.map((x:any)=>{const kind=kindOf(x);return <article className="media-card" key={x.id}>
     {kind==="video"&&x.fileUrl?<video controls preload="metadata" poster={x.thumbnailUrl||undefined} src={x.fileUrl}>{x.captionsUrl&&<track kind="captions" src={x.captionsUrl} label="Captions"/>}</video>:kind==="image"&&x.fileUrl?<img src={x.fileUrl} alt={x.title}/>:x.thumbnailUrl?<img src={x.thumbnailUrl} alt=""/>:<div className="media-fallback"><Clapperboard size={34}/></div>}
     <div className="media-body"><b>{x.title}</b><small>{(x.assetType||"media").replaceAll("_"," ")}{x.durationSeconds?` · ${Math.floor(x.durationSeconds/60)}:${String(Math.round(x.durationSeconds%60)).padStart(2,"0")}`:""}{x.createdAt?` · ${new Date(x.createdAt).toLocaleDateString()}`:""}</small>
     {kind==="audio"&&x.fileUrl&&<audio controls preload="metadata" src={x.fileUrl}/>}
     {x.description&&<p>{x.description}</p>}
     {kind==="other"&&x.fileUrl&&<a className="text-button" href={x.fileUrl} target="_blank" rel="noreferrer">Open media <ExternalLink size={13}/></a>}
     {x.transcript&&<button className="text-button" onClick={()=>setMediaTranscript(mediaTranscript===x.id?"":x.id)}>{mediaTranscript===x.id?"Hide transcript":"View transcript"}</button>}
     {x.transcript&&mediaTranscript===x.id&&<div className="transcript-box">{x.transcript}</div>}
     </div></article>})}</div>:<Empty title="Nothing in this filter">No media of this kind has been published yet.</Empty>}
   </div>;
  }
  if(tool==="share"){
   if(depthError.share)return <div className="surface-padding"><Empty title="Share could not be loaded">{depthError.share}</Empty><button className="secondary" onClick={()=>loadDepth("share")}>Try again</button></div>;
   if(!shareData)return <div className="surface-padding"><Empty title="Opening share…">Your share links and study groups.</Empty></div>;
   const s=shareData,links=s.sharedLinks||[],groups=s.studyGroups||[],sh=s.shareable||{notes:[],readingLists:[],notebookPages:[]};
   const resourceOptions=[...(sh.notes||[]).map((n:any)=>({key:`note:${n.id}`,label:`Note — ${n.label}`})),...(sh.readingLists||[]).map((n:any)=>({key:`reading_list:${n.id}`,label:`Reading list — ${n.label}`})),...(sh.notebookPages||[]).map((n:any)=>({key:`notebook_page:${n.id}`,label:`Notebook page — ${n.label}`}))];
   const RES_LABEL:Record<string,string>={note:"Note",reading_list:"Reading list",notebook_page:"Notebook page"};
   return <div className="surface-padding">
    {shareError&&<div className="notice error" role="alert"><span>{shareError}</span><button aria-label="Dismiss message" onClick={()=>setShareError("")}><X size={15}/></button></div>}
    <h3>Share a link</h3>
    {resourceOptions.length?<>
     <div className="share-controls">
      <select aria-label="What to share" value={shareResource} onChange={e=>setShareResource(e.target.value)}><option value="">Choose what to share…</option>{resourceOptions.map(o=><option key={o.key} value={o.key}>{o.label}</option>)}</select>
      <select aria-label="Link expiry" value={shareExpiry} onChange={e=>setShareExpiry(e.target.value)}><option value="never">Never expires</option><option value="7">Expires in 7 days</option><option value="30">Expires in 30 days</option><option value="90">Expires in 90 days</option></select>
      <button className="primary" disabled={depthBusy==="share-link"} onClick={createShareLink}>{depthBusy==="share-link"?"Creating…":"Create link"}</button>
     </div>
     {createdLink&&<div className="created-link"><code>{createdLink}</code><button className="secondary" onClick={()=>{const full=createdLink.startsWith("http")?createdLink:`${window.location.origin}${createdLink}`;navigator.clipboard?.writeText(full).then(()=>setCopiedLink(true)).catch(()=>{})}}>{copiedLink?<><Check size={13}/> Copied</>:<><Copy size={13}/> Copy link</>}</button><small>This link is shown once — copy it now. Anyone with it can view the resource until it expires or is turned off.</small></div>}
    </>:<p className="subtle">You don&apos;t have anything shareable yet. Notes you write, reading lists you keep, and notebook pages you make can be shared from here.</p>}
    <h3>Your share links</h3>
    {links.length?links.map((l:any)=><div className="work-row" key={l.id}><Link2 size={18}/><div><b>{RES_LABEL[l.resourceType]||"Shared resource"}</b><small>{l.shareType?`${l.shareType.replaceAll("_"," ")} access · `:""}{l.accessCount} view{l.accessCount===1?"":"s"}{l.createdAt?` · Created ${new Date(l.createdAt).toLocaleDateString()}`:""}</small></div><span className="status">{l.expiresAt?`Expires ${new Date(l.expiresAt).toLocaleDateString()}`:"No expiry"}</span></div>):<Empty title="No share links yet">You haven&apos;t shared anything. Create a link above and it will be tracked here.</Empty>}
    <h3>Study groups</h3>
    {groups.length?groups.map((g:any)=><div className="work-row" key={g.id}><Users size={18}/><div><b>{g.groupName}</b>{g.description&&<small>{g.description}</small>}</div><span className="status">{g.currentMembers}{g.maxMembers?` / ${g.maxMembers}`:""} members{g.myRole?` · You: ${g.myRole}`:""}</span></div>):<Empty title="No study groups yet">You&apos;re not in any study groups. Create one below, or accept an invite from a classmate.</Empty>}
    <div className="share-grid">
     <div className="depth-panel"><h3>Create a group</h3><div className="depth-form"><input aria-label="Group name" placeholder="Group name" maxLength={120} value={groupName} onChange={e=>setGroupName(e.target.value)}/><input aria-label="Group description" placeholder="What is this group for? (optional)" maxLength={500} value={groupDesc} onChange={e=>setGroupDesc(e.target.value)}/><button className="primary" disabled={depthBusy==="share-group"} onClick={createGroup}>{depthBusy==="share-group"?"Creating…":"Create group"}</button></div></div>
     <div className="depth-panel"><h3><UserPlus size={15}/> Invite to a group</h3>{groups.length?<div className="depth-form">
      <select aria-label="Group" value={inviteGroup} onFocus={loadContacts} onChange={e=>setInviteGroup(e.target.value)}><option value="">Choose a group…</option>{groups.map((g:any)=><option key={g.id} value={g.id}>{g.groupName}</option>)}</select>
      <select aria-label="Person to invite" value={inviteUser} onFocus={loadContacts} onChange={e=>setInviteUser(e.target.value)}><option value="">Choose a contact…</option>{(contacts||[]).map((c:any)=><option key={c.userId} value={c.userId}>{c.name||"Contact"}{c.context?` — ${c.context}`:""}</option>)}</select>
      <button className="primary" disabled={depthBusy==="share-invite"} onClick={sendInvite}>{depthBusy==="share-invite"?"Inviting…":"Invite"}</button>
      {inviteDone&&<p className="subtle">Invited — they&apos;ll see the group in their Share page.</p>}
      <small>Invites add the person to the group in Learn. No email is sent from here.</small>
     </div>:<p className="subtle">Create a group first, then invite your classmates here.</p>}</div>
    </div>
   </div>;
  }
  if(tool==="meeting")return <div className="surface-padding"><div className="intro-row"><div><span className="eyebrow">MEETING ROOM</span><h2>A place for human support.</h2></div><Video size={26}/></div><p className="subtle">Professor keeps your place. Your enrolled courses’ live Zoom classes appear here, in the canvas — join from the video box below.</p><div className="meeting-live-box"><h3>Live classes for your courses</h3>{!liveSessionsLoaded?<p className="subtle">Loading your live classes…</p>:liveSessions.length===0?<p className="subtle">No live class is scheduled for your enrolled courses right now. When an instructor schedules one, its video box appears here.</p>:liveSessions.map((ls:any)=>{const liveNow=ls.startsAt&&(!ls.endsAt||new Date(ls.endsAt).getTime()>=Date.now())&&new Date(ls.startsAt).getTime()<=Date.now();return <div className="meeting-detail" key={ls.id}><h3>{ls.title}</h3><p>{ls.courseTitle} · {ls.startsAt?new Date(ls.startsAt).toLocaleString():"Unscheduled"} · {liveNow?"Live now":ls.status}</p>{ls.joinable?<><div style={{width:"100%",height:360,border:"1px solid #ddd",borderRadius:8,overflow:"hidden"}}><iframe title={`Live class: ${ls.title}`} src={zoomEmbed(ls.meetingUrl)} style={{width:"100%",height:"100%",border:0}} allow="camera; microphone; fullscreen; display-capture" /></div><p className="subtle">If the meeting does not load inside this box, Zoom is blocking the frame — use Join instead.</p><a className="primary" target="_blank" rel="noreferrer" href={ls.meetingUrl}>Join Zoom meeting <ExternalLink size={14}/></a></>:<><span className="status">No video link yet — this session has no Zoom room attached, so there is no call to join.</span></>}</div>})}</div><div className="meeting-preview">{camera?<video ref={video} muted playsInline/>:<><Video size={35}/><p>Your camera is off</p></>}<span>LOCAL PREVIEW · NOT TRANSMITTING</span></div><button className="secondary" onClick={cameraPreview}>{camera?<Square size={15}/>:<Video size={15}/>} {camera?"Stop camera":"Test camera"}</button>{cameraError&&<p role="alert">{cameraError}</p>}{(school.meetings.length?school.meetings:[{id:"general",title:"Classroom co-host",room:"No provider connected"}]).map((m:any)=><div className="meeting-detail" key={m.id}><h3>{m.title}</h3><p>{m.room} · {m.startsAt?new Date(m.startsAt).toLocaleString():"Schedule with your co-host"}</p>{meetingLinks[String(m.id)]?<a className="primary" target="_blank" rel="noreferrer" href={meetingLinks[String(m.id)]}>Open connected meeting <ExternalLink size={14}/></a>:<><span className="status">Meeting link required</span><form className="meeting-link" onSubmit={e=>{e.preventDefault();storeMeeting(String(m.id))}}><input aria-label="Meeting URL" placeholder="https://meet.google.com/…" value={meetingLink} onChange={e=>setMeetingLink(e.target.value)}/><button className="secondary" disabled={!meetingLink}>Connect</button></form><small>Saved to this browser. No call is created by connecting a link.</small></>}</div>)}</div>;
  return null;
 }

 return <main className="classroom" style={{"--subject":tone} as React.CSSProperties} data-testid="classroom">
  <header className="top-rail">
   <button className="wordmark" aria-label="All About Pawz Academy" onClick={()=>navigate("lesson")}><span className="brand-academy">All About Pawz Academy</span><img src="/unleashe-logo.png" alt="UnLeashe" className="brand-logo"/></button>
   <span className="brand-divider"/>
   <div className="learner-id"><span className="avatar">{initialsOf(identity?.name)}</span><div><b>{identity?.name||"Learner"}</b><small>{course?.grade||"Diploma"} <span>· Leashed learner</span></small></div></div>
   <label className="course-switch"><BookOpen size={17}/><select aria-label="Active course" value={active} disabled={!!busy||locked||!courses.length} onChange={e=>changeCourse(Number(e.target.value))}>{!courses.length&&<option value={0}>Your classroom</option>}{courses.map(c=><option key={c.id} value={c.id}>{short(c)}</option>)}</select></label>
   <div className="search-wrap"><Search size={16}/><input aria-label="Search classroom" placeholder="Find a lesson, course or task" value={search} onChange={e=>setSearch(e.target.value)}/>{voiceSupported&&<button type="button" className={`voice-btn${listening?" listening":""}`} aria-label="Voice search" aria-pressed={listening} onClick={startVoice}><Mic size={15}/></button>}{search&&<button aria-label="Close search" onClick={()=>setSearch("")}><X size={15}/></button>}{search&&<div className="search-results">{filteredCourses.map(c=><button key={c.id} onClick={()=>{setSearch("");void changeCourse(c.id)}}><BookOpen size={15}/><span>{short(c)}<small>Enrolled course</small></span></button>)}{searchItems.map(i=><button key={i.course.id+i.key} onClick={()=>{setSearch("");void startWork(i)}}><FileText size={15}/><span>{i.title}<small>{short(i.course)} · {i.kind}</small></span></button>)}{(gResults?.courses||[]).filter((gc:any)=>!(courses as any[]).some((c:any)=>c.uuid===gc.id)).map((gc:any)=><button key={"g"+gc.id} onClick={()=>openGlobalCourse(gc)}><GraduationCap size={15}/><span>{gc.title}<small>Published course{gc.category?` · ${gc.category}`:""} — enroll to open</small></span></button>)}{(gResults?.lessons||[]).map((gl:any)=><button key={"l"+gl.id} onClick={()=>openGlobalLesson(gl)}><BookOpen size={15}/><span>{gl.title}<small>Lesson{gl.courseTitle?` · ${gl.courseTitle}`:""}</small></span></button>)}{!filteredCourses.length&&!searchItems.length&&!(gResults?.courses||[]).length&&!(gResults?.lessons||[]).length&&<p>No matching courses or tasks.</p>}</div>}</div>
   <button className="icon-btn notifications" aria-label="Open notifications" onClick={()=>navigate("alerts")}><Bell size={19}/>{(school.unreadNotifications||0)>0&&<i/>}</button>
   <button className="icon-btn" aria-label={voice?"Mute Professor":"Enable Professor voice"} onClick={()=>{setVoice(v=>!v);if(voice){window.speechSynthesis?.cancel();setSpeaking(false)}}}>{voice?<Volume2 size={19}/>:<VolumeX size={19}/>}</button>
   <button className="icon-btn" aria-label="Sign out" onClick={async()=>{try{await fetch("/api/auth/logout",{method:"POST"})}catch{} document.cookie="leashed_user=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";window.location.href="/learn/sign-in"}}><LogOut size={19}/></button>
  </header>

  <div className="mobile-context"><button className={mobilePanel==="day"?"selected":""} onClick={()=>setMobilePanel(mobilePanel==="day"?"work":"day")}><CalendarDays size={15}/>School day</button><span>{short(course)}</span><button className={mobilePanel==="attention"?"selected":""} onClick={()=>setMobilePanel(mobilePanel==="attention"?"work":"attention")}><Bell size={15}/>Attention</button></div>

  <div className={`room-grid mobile-${mobilePanel}`}>
   <aside className="left-room" data-testid="professor-and-day">
    <section className="professor" data-testid="professor">
     <div className="professor-image"><img src="/professor.png" alt="Professor portrait"/><div className="professor-label"><span className="dot"/> PROFESSOR <span>AI instructor</span></div><span className="portrait-disclosure">AI portrait · ZAI powered</span><span className={`voice-indicator ${speaking?"speaking":""}`} aria-label={speaking?"Speaking":"Voice idle"}>{[1,2,3,4,5].map(n=><i key={n}/>)}</span></div>
     <div className="professor-caption" aria-live="polite"><span className="pill">Powered by AI</span><p>{caption.replace(/[*#]/g,"")}</p></div>
     <div className="teacher-controls"><button disabled={!!busy||!day||locked||handoff} onClick={()=>cmd("ASK_PROFESSOR",{message:"Teach one small next step from the current companion. Keep it under 70 words; don't answer the check."})}><Play size={14}/>Teach</button><button disabled={!!busy||!day||locked||handoff} onClick={()=>cmd("ASK_PROFESSOR",{message:"Reframe the current idea using a different example. Keep it under 70 words; don't answer the active check."})}><RefreshCw size={13}/>Reframe</button><button className={transcript?"selected":""} aria-label="Professor transcript" onClick={()=>setTranscript(v=>!v)}><MessageSquare size={14}/></button></div>
     {transcript&&<div className="transcript"><div className="row"><b>Conversation</b><button aria-label="Close transcript" onClick={()=>setTranscript(false)}><X size={15}/></button></div>{messages.map((m:any,i:number)=><p key={m.id||i}><b>{m.role==="professor"?"Professor":"You"}</b>{m.content}</p>)}</div>}
     <form className="professor-ask" onSubmit={e=>{e.preventDefault();void ask()}}><input aria-label="Ask Professor" placeholder="Ask Professor…" value={question} onChange={e=>setQuestion(e.target.value)} disabled={!day||locked||handoff}/><button aria-label="Send to Professor" disabled={!!busy||!question.trim()||locked||handoff}><Send size={15}/></button></form>
    </section>
    <section className="day-agenda" data-testid="day-agenda"><div className="panel-heading"><h3>Your school day</h3><button onClick={()=>navigate("calendar")} aria-label="Open full calendar"><CalendarDays size={15}/></button></div><div className="agenda-date"><span>{school.schoolDate?new Date(school.schoolDate+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"}):"Your schedule"}</span><span>{courses.length} courses</span></div><div className="agenda-scroll">{schedule.map((b:any)=>{const c=courses.find(c=>c.id===b.courseId);return <button disabled={!!busy} key={b.id} onClick={()=>onBlock(b)} className={b.id===currentBlock?.id?"current":""}><time>{clock(b.startsAt).replace(" AM","").replace(" PM","")}</time><i style={{background:c?subjectColor(c):"#b6b0a5"}}/><span><b>{b.blockType==="REMEDIATION"?"Targeted support":c?short(c):b.title.replace("Professor check-in and Day preview","Advisory")}</b><small>{b.deficiencyFocus||b.title.split(" · ")[1]||b.blockType.toLowerCase()}</small></span>{b.id===currentBlock?.id&&<ChevronRight size={14}/>}</button>})}{!schedule.length&&<p className="subtle">No blocks scheduled for this date. Your enrolled courses remain available.</p>}</div><button className="break-button" disabled={!day||!!busy||state==="CLOSED"} onClick={()=>locked?navigate("lesson"):cmd("TAKE_BREAK")}><Pause size={13}/>{locked?`Break · ${breakText}`:"Take a 15-minute break"}<ChevronRight size={14}/></button></section>
   </aside>
   <section className="work-surface" data-testid="work-surface">
    <header className="work-heading"><div><div className="breadcrumbs"><span style={{color:tone}}>{short(course)}</span><ChevronRight size={11}/><span>{tool==="lesson"?`Lesson ${(day?.currentLesson||0)+1} of ${lessons.length||"—"}`:tool==="courses"?"Enrolled courses":title}</span></div><h1>{cohost?"Co-host classroom":title||"Your classroom"}</h1></div><span className="live-state"><i/>{busy?"Working…":locked?"On break":handoff?"Hand raised":hasWork?workKind==="QUIZ"?"Quiz":"Assignment":"Learning"}</span></header>
    {(error||notice)&&<div role={error?"alert":"status"} className={`notice ${error?"error":""}`}><span>{error||notice}</span><button aria-label="Dismiss message" onClick={()=>{setError("");setNotice("")}}><X size={15}/></button></div>}
    <div className="work-scroll" ref={scroll} data-testid="work-scroll">{Center()}</div>
    <footer className="work-footer"><button className="text-button" disabled={!day} onClick={()=>navigate("ledger")}><Clock3 size={13}/><span>Work is saved</span></button><span>{hasWork?"Submission ≠ mastery":"Companion-guided instruction"}</span><button className="text-button" disabled={!day||!!busy||locked} onClick={()=>cmd("CLOSE_DAY")}>End block <ArrowRight size={13}/></button></footer>
   </section>
   <aside className="attention-rail" data-testid="attention-rail">
    <section className="attention-top"><div className="panel-heading"><h3>Attention & inbox</h3><button aria-label="View inbox" onClick={()=>navigate("inbox")}><ArrowUpRight size={16}/></button></div><button className="attention-item" onClick={()=>navigate("courses")}><span className="attention-icon"><Target size={18}/></span><span><b>{enrollment?.priority==="High"?"A little extra support":"Your learning focus"}</b><small>{enrollment?.deficiencyFocus||"Choose a course to find your next step"}</small><em>Sample support plan</em></span></button><button className="attention-item" onClick={()=>navigate("inbox")}><span className="attention-icon blue"><MessageSquare size={18}/></span><span><b>Classroom messages</b><small>{ws.messages.length?`${ws.messages.length} saved conversation${ws.messages.length===1?"":"s"}`:"Nothing waiting. You’re all caught up."}</small></span><ChevronRight size={14}/></button><button className="raise-hand" disabled={!day||!!busy||handoff||locked} onClick={()=>cmd("RAISE_HAND",{reason:"Learner requested help from the classroom canvas"})}><Hand size={17}/>{handoff?"Hand raised":"Raise hand"}</button><small className="hand-note">Your work and context go with your request.</small></section>
    <section className="submissions-panel"><div className="panel-heading"><h3>Recent submissions</h3><button aria-label="View all submissions" onClick={()=>navigate("submissions")}><ArrowUpRight size={16}/></button></div><div className="mini-list">{school.submissions.slice(0,3).map((s:any)=><button key={`${s.courseId}-${s.assignmentKey}`} onClick={()=>navigate("submissions")}><span className="file-icon"><FileText size={17}/></span><span><b>{s.title}</b><small>{short({title:s.courseTitle})} · submitted</small></span><CheckCheck size={15}/></button>)}{!school.submissions.length&&<p className="subtle">Your submitted work will appear here.</p>}</div></section>
    <section className="quick-notes"><div className="panel-heading"><h3>Notes on your desk</h3><button aria-label="Open notebook" onClick={()=>navigate("notes")}><NotebookPen size={16}/></button></div><div className="pinned-notes">{ws.notes.filter((n:any)=>n.courseId===active&&n.mine!==false).slice(0,2).map((n:any)=><button key={n.id} onClick={()=>navigate("notes")}><i/><span>{n.body}</span></button>)}</div><textarea aria-label="Quick note" placeholder="An idea worth keeping…" value={note} onChange={e=>setNote(e.target.value)}/><button className="text-button" disabled={!note.trim()} onClick={saveNote}>{savedNote?<Check size={13}/>:<Plus size={13}/>} {savedNote?"Saved":"Save note"}</button></section>
    <section className="next-up"><small>UP NEXT</small><button onClick={()=>nextBlock?void onBlock(nextBlock):navigate("calendar")}><span><b>{nextBlock?.title||"Review your school day"}</b><small>{nextBlock?clock(nextBlock.startsAt):"Your schedule & calendar"}</small></span><ArrowRight size={17}/></button></section>
   </aside>
  </div>
  <nav className="bottom-rail" aria-label="Classroom tools" data-testid="bottom-rail">{TOOLS.map(([id,label,Icon])=><button key={id} aria-label={label} aria-current={tool===id&&!cohost?"page":undefined} className={tool===id&&!cohost?"active":""} onClick={()=>navigate(id)}><Icon size={21} strokeWidth={1.6}/><span>{label}</span></button>)}<span className="rail-divider"/><button aria-label="Co-host review" onClick={openCohost}><Headphones size={21} strokeWidth={1.6}/><span>Co-host</span></button></nav>
 </main>;
}

function EventForm({save,courseId}:any){const [title,setTitle]=useState(""),[when,setWhen]=useState("");return <form className="event-form" onSubmit={async e=>{e.preventDefault();if(await save({action:"save-event",courseId,title,startsAt:when,kind:"Personal"})){setTitle("");setWhen("")}}}><input aria-label="Event title" placeholder="Add a personal event" value={title} onChange={e=>setTitle(e.target.value)} required/><input aria-label="Event date and time" type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)} required/><button className="secondary"><Plus size={14}/> Add</button></form>}
function ConceptDiagram({course,index}:{course:Course;index:number}){
 const bio=/Biology/i.test(course.title);
 if(bio&&index===0)return <figure className="concept-figure"><svg viewBox="0 0 330 250" role="img" aria-label="Simplified cell diagram: cell membrane around the cell, a nucleus inside, and mitochondria"><path d="M71 58C123 13 228 24 265 85C307 156 254 218 177 222C99 226 28 183 38 119C40 94 54 74 71 58Z" fill="#e1f1e8" stroke="#71ae95" strokeWidth="3"/><path d="M78 65C130 24 222 39 256 92C284 147 244 206 176 212C107 218 47 177 48 127C50 100 63 79 78 65Z" fill="none" stroke="#b5d5c5" strokeWidth="1.5"/><ellipse cx="143" cy="116" rx="45" ry="38" fill="#d3cfeb" stroke="#8b7eaf" strokeWidth="2"/><circle cx="139" cy="119" r="15" fill="#998bbd"/><path d="M207 148C222 134 247 143 244 160C239 181 208 184 198 170C193 162 199 154 207 148Z" fill="#ffe3d3" stroke="#d94817" strokeWidth="2"/><path d="M208 161l8-8 3 14 7-15 4 12 8-7" fill="none" stroke="#c2410c" strokeWidth="2"/><path d="M76 148c15-18 39-9 33 9-6 14-32 21-38 8-2-7 1-11 5-17Z" fill="#ffe3d3" stroke="#d94817" strokeWidth="2"/><path d="M77 157l9-5 1 12 8-15 4 12" fill="none" stroke="#c2410c" strokeWidth="2"/>{[[180,75],[83,95],[184,174],[225,108],[129,182],[62,132]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3" fill="#90b9a5"/>)}<path d="M172 98L217 49H299M239 156h62M77 67L54 29H7" stroke="#8b9995" fill="none"/><text x="226" y="43">Nucleus</text><text x="236" y="148">Mitochondrion</text><text x="7" y="21">Cell membrane</text></svg><figcaption>Structure supports function <span>Illustrative diagram</span></figcaption></figure>;
 const math=/Algebra/i.test(course.title),english=/English/i.test(course.title);
 return <figure className="concept-figure"><div className="concept-map"><span>{math?"TRANSLATE":english?"MAKE A CLAIM":"CONNECT IDEAS"}</span><div>{math?<><b>Words</b><ArrowDown/><b>Expression</b><ArrowDown/><b>Reasoning</b></>:english?<><b>Claim</b><ArrowDown/><b>Evidence</b><ArrowDown/><b>Commentary</b></>:<><b>Observe</b><ArrowDown/><b>Explain</b><ArrowDown/><b>Apply</b></>}</div></div><figcaption>A way to organize your thinking</figcaption></figure>
}
function ArrowDown(){return <svg width="12" height="20" viewBox="0 0 12 20" aria-hidden="true"><path d="M6 0v17m-4-5 4 5 4-5" fill="none" stroke="currentColor" strokeWidth="1.3"/></svg>}