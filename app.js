// Metadata-only Agentic Career Coach (no external backends)
const state = {
  resumeText: "",
  extracted: { skills: [], keywords: [], degree: null, years: 0, cgpa: null },
  prefs: { locations: ["Remote", "Bengaluru"], interests: ["Data Science","AI","Web"] },
  academics: { degree: "B.Tech", year: 3, cgpa: 8.2 },
  jobs: [],
  skillsTaxonomy: {},
  matches: [],
  coach: []
};

// Utility
const el = (id) => document.getElementById(id);
const uniq = (arr) => [...new Set(arr)];
const byScoreDesc = (a,b)=>b.score-a.score;

// ---- Academic parsing helpers ----
function parseCGPA(text){
  const rx = /(cgpa|gpa)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:\/(\d+(?:\.\d+)?))?/ig;
  let m, best=null;
  while((m = rx.exec(text))){
    const val = parseFloat(m[2]);
    const denom = m[3] ? parseFloat(m[3]) : null;
    let tenScale = val;
    if(denom && denom !== 10){ tenScale = (val/denom)*10; }
    if(!best || tenScale > best) best = tenScale;
  }
  return best ? Number(best.toFixed(2)) : null;
}

function renderEligibility(){
  const root = el("eligibilityList");
  root.innerHTML = "";
  state.jobs.forEach(job=>{
    const okCG = state.academics.cgpa >= (job.minCGPA || 0);
    const okYr = state.academics.year >= (job.minYear || 0);
    const eligible = okCG && okYr;
    const gapCg = Math.max(0, (job.minCGPA || 0) - (state.academics.cgpa || 0)).toFixed(2);
    const gapYr = Math.max(0, (job.minYear || 0) - (state.academics.year || 0));
    const badge = eligible ? "Eligible ✓" : "Not eligible";
    const why = eligible ? "meets CGPA & year" : (okCG ? `need year ${gapYr}` : (okYr ? `need CGPA +${gapCg}` : `need CGPA +${gapCg} & year ${gapYr}`));
    const d=document.createElement("div");
    d.className="cardItem";
    d.innerHTML = `<b>${job.company}</b> — ${job.title} <span class="badge">${badge}</span><br>
      Min CGPA: ${job.minCGPA || "—"} | Min Year: ${job.minYear || "—"} | You: CGPA ${state.academics.cgpa ?? "—"}, Year ${state.academics.year} (${why})`;
    root.appendChild(d);
  });
}

// ---- Extra parsing helpers ----
function parseContacts(text){
  const email = (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig)||[])[0] || null;
  const phone = (text.match(/\b(\+?\d[\d\s\-]{7,}\d)\b/g)||[])[0] || null;
  const github = (text.match(/https?:\/\/(?:www\.)?github\.com\/[^\s)]+/ig)||[])[0] || null;
  const linkedin = (text.match(/https?:\/\/(?:www\.)?linkedin\.com\/[^\s)]+/ig)||[])[0] || null;
  return { email, phone, github, linkedin };
}

function parseUniversity(text){
  const m = text.match(/\b([A-Z][A-Za-z .&-]{2,}\bUniversity)\b/g);
  return m ? m[0] : null;
}

function parseAcademicYears(text){
  const m = text.match(/(20\d{2})\s*[–-]\s*(20\d{2})/);
  if(!m) return null;
  const start = parseInt(m[1],10), end = parseInt(m[2],10);
  const yr = new Date().getFullYear();
  let yearIndex = Math.min(4, Math.max(1, (yr - start) + 1));
  if(yr > end) yearIndex = 4;
  return { start, end, derivedYear: yearIndex };
}

function categorizeSkills(skills){
  const cats = { Languages: [], Frameworks_Tools: [], Data_ML: [], Soft: [], Other: [] };
  const isLang = new Set(["python","javascript","typescript","java","c++","c","kotlin","sql","html","css"]);
  const dataML = new Set(["pandas","numpy","scikit-learn","statistics","pytorch","tensorflow","nlp","transformers","power bi","excel","matplotlib","data pipelines","ml ops"]);
  const soft = new Set(["communication","leadership","teamwork","problem solving"]);
  const tools = new Set(["react","node.js","rest","git","graphql","docker"]);
  skills.forEach(s=>{
    const k = s.toLowerCase();
    if(isLang.has(k)) cats.Languages.push(s);
    else if(dataML.has(k)) cats.Data_ML.push(s);
    else if(soft.has(k)) cats.Soft.push(s);
    else if(tools.has(k)) cats.Frameworks_Tools.push(s);
    else cats.Other.push(s);
  });
  return cats;
}

// Load metadata
async function init() {
  const [jobs, skills] = await Promise.all([
    fetch("./data/jobs.json").then(r=>r.json()),
    fetch("./data/skills.json").then(r=>r.json())
  ]);
  state.jobs = jobs;
  state.skillsTaxonomy = skills;
  populateFilters(jobs);
  bootstrapInterview(jobs);
  analyzeResume(); // show defaults
}
function populateFilters(jobs){
  const set = new Set();
  jobs.forEach(j=>set.add(j.location));
  const sel = el("locationFilter");
  [...set].sort().forEach(loc=>{
    const o=document.createElement("option");o.value=loc;o.textContent=loc;sel.appendChild(o);
  });
}

// Simple skill extraction (keyword based)
function extractFromResume(text){
  const lower = text.toLowerCase();
  const keywords = [];
  const skills = [];
  const cgpa = parseCGPA(text);
  const contacts = parseContacts(text);
  const university = parseUniversity(text);
  const acad = parseAcademicYears(text);
  Object.keys(state.skillsTaxonomy).forEach(cat=>{
    state.skillsTaxonomy[cat].forEach(s=>{
      const t=s.toLowerCase();
      if(lower.includes(t)){
        keywords.push(t);
        skills.push(s);
      }
    });
  });
  const degree = /(b\.?tech|bachelor|m\.?tech|master|bsc|msc|be|me)/i.test(text) ? RegExp.$1 : null;
  const years = (text.match(/\b(\d+)\+?\s*(years?|yrs)/gi)||[]).reduce((mx,seg)=>{
    const m=seg.match(/(\d+)/);return Math.max(mx, m?parseInt(m[1]):0);
  },0);
  return { skills: uniq(skills), keywords: uniq(keywords), degree, years, cgpa, contacts, university, acad };
}

// Match scoring
function scoreJob(job, extracted){
  const jobSkills = new Set(job.skills.map(s=>s.toLowerCase()));
  const resSkills = new Set(extracted.skills.map(s=>s.toLowerCase()));
  let overlap = 0;
  resSkills.forEach(s=>{ if(jobSkills.has(s)) overlap++; });
  const base = overlap / Math.max(1, jobSkills.size);

  let bonus = 0;
  if(state.prefs.locations.includes(job.location)) bonus += 0.07;
  if(job.track.some(t=>state.prefs.interests.includes(t))) bonus += 0.07;
  if(el("includeAcademics").checked){
    if(job.minYear && state.academics.year >= job.minYear) bonus += 0.06;
    if(job.minCGPA && state.academics.cgpa >= job.minCGPA) bonus += 0.05;
  }
  if(job.type === "Internship") bonus += 0.05;

  const score = Math.min(1, (base*0.8) + bonus);
  return Number((score*100).toFixed(1));
}

function renderMatches(){
  const q = el("searchBox").value.toLowerCase().trim();
  const loc = el("locationFilter").value;
  const typ = el("typeFilter").value;
  let list = state.matches.slice();

  if(q){
    const haystack = (obj)=> (obj.job.title + " " + obj.job.company + " " + obj.job.skills.join(" ") + " " + obj.job.track.join(" ") + " " + obj.job.location).toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    list = list.filter(m=> tokens.every(t=> haystack(m).includes(t)));
  }
  if(loc){ list = list.filter(m=>m.job.location===loc); }
  if(typ){ list = list.filter(m=>m.job.type===typ); }
  const eligibleOnly = el("eligibleOnly").checked;
  if(eligibleOnly){ list = list.filter(m=> m.eligible); }
  const minCg = parseFloat(el("minCgpa").value || "0");
  list = list.filter(m=> (state.academics.cgpa || 0) >= minCg);

  const root = el("matches");
  root.innerHTML = "";
  if(list.length === 0){
    const d = document.createElement("div");
    d.className = "cardItem";
    d.innerHTML = "No matches. Try clearing the search, changing location/type, or click <b>Reset Filters</b>.";
    root.appendChild(d);
    return;
  }

  list.forEach(m=>{
    const d = document.createElement("div");
    d.className = "cardItem";
    d.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center">
        <div>
          <div style="font-weight:700">${m.job.title}</div>
          <div style="opacity:.8">${m.job.company} • ${m.job.location} • <span class="badge">${m.job.type}</span></div>
        </div>
        <div class="score">${m.score}%</div>
      </div>
      <div style="margin-top:6px">
        ${m.job.skills.map(s=>`<span class="badge">${s}</span>`).join("")}
      </div>
      <div style="margin-top:6px;color:#b8c6ff">${m.justification}</div>
    `;
    root.appendChild(d);
  });
}

function analyzeResume(){
  state.resumeText = el("resumeInput").value || "";
  state.extracted = extractFromResume(state.resumeText);
  if(state.extracted.cgpa){ state.academics.cgpa = state.extracted.cgpa; }
  if(state.extracted.acad && state.extracted.acad.derivedYear){ state.academics.year = state.extracted.acad.derivedYear; }

  const cats = categorizeSkills(state.extracted.skills);
  const lines = [];
  lines.push(`Languages: ${cats.Languages.join(", ") || "—"}`);
  lines.push(`Frameworks/Tools: ${cats.Frameworks_Tools.join(", ") || "—"}`);
  lines.push(`Data/ML: ${cats.Data_ML.join(", ") || "—"}`);
  lines.push(`Soft skills: ${cats.Soft.join(", ") || "—"}`);
  lines.push(`Other skills: ${cats.Other.join(", ") || "—"}`);
  lines.push(`Degree hint: ${state.extracted.degree || "Unknown"}${state.extracted.university ? " @ "+state.extracted.university : ""}`);
  if(state.extracted.acad){ lines.push(`Academic window: ${state.extracted.acad.start}–${state.extracted.acad.end} (derived year ${state.academics.year})`); }
  lines.push(`CGPA (10-scale): ${state.academics.cgpa ?? "—"}`);
  lines.push(`Experience (approx): ${state.extracted.years} years`);
  if(state.extracted.contacts.email) lines.push(`Email: ${state.extracted.contacts.email}`);
  if(state.extracted.contacts.phone) lines.push(`Phone: ${state.extracted.contacts.phone}`);
  if(state.extracted.contacts.github) lines.push(`GitHub: ${state.extracted.contacts.github}`);
  if(state.extracted.contacts.linkedin) lines.push(`LinkedIn: ${state.extracted.contacts.linkedin}`);

  const ul = el("insightsList"); ul.innerHTML="";
  lines.forEach(t=>{ const li=document.createElement("li"); li.textContent=t; ul.appendChild(li); });

  // Build matches
  const includePrefs = el("includePreferences").checked;
  state.matches = state.jobs.map(job=>{
    const s = scoreJob(job, state.extracted);
    const topMissing = job.skills.filter(js=>!state.extracted.skills.map(x=>x.toLowerCase()).includes(js.toLowerCase())).slice(0,3);
    const prefs = includePrefs ? " | Pref fit: " + (state.prefs.locations.includes(job.location) ? "Location ✓ " : "") + (job.track.some(t=>state.prefs.interests.includes(t)) ? "Track ✓": "") : "";
    const eligible = (state.academics.cgpa >= (job.minCGPA||0)) && (state.academics.year >= (job.minYear||0));
    return {
      job,
      score: s,
      eligible,
      justification: `Skill overlap ${s.toFixed(1)}%. ${eligible? "Eligible ✓" : "Not eligible"} | Missing: ${topMissing.join(", ") || "—"}${prefs}`
    };
  }).sort(byScoreDesc);

  renderMatches();
  renderEligibility();
  bootstrapInterview(state.jobs);
}

// Coach Guidance (same as earlier)
function coachTemplate(target, focus){
  const common = `Target: ${target || "—"}
Detected skills: ${state.extracted.skills.join(", ") || "—"}
Academic: ${state.academics.degree}, year ${state.academics.year}, CGPA ${state.academics.cgpa}`;
  const map = {
    cv: `CV Tips\n${common}\n- Put strongest skills in top third.\n- Quantify 3 achievements with metrics.\n- Mirror 5 keywords from job JD.\n- Keep to 1 page; ATS-friendly formatting.`,
    cover: `Cover Letter\n${common}\nIntro: 1–2 lines on motivation.\nBody: 2 projects aligned with JD.\nClose: availability + call to action.`,
    portfolio: `Portfolio/GitHub\n${common}\n- Pin 3 repos matching JD skills.\n- Add README with problem, approach, results.\n- Include live demo or notebook screenshots.`,
    ats: `ATS Optimization\n${common}\n- Use exact phrasing from JD for key skills.\n- Avoid tables/columns.\n- Export as PDF, standard fonts.`,
    network: `Networking Message\n${common}\n"Hi {Name}, I admire ${target}. I'd value 10 minutes to learn about your path and team focus. Happy to share projects in ${state.extracted.skills[0] || "my field"}."`,
    interview: `Interview Prep\n${common}\n- Practice STAR stories (3).\n- Review DS/Algo basics.\n- Prepare 3 smart questions about the team and roadmap.`
  };
  return map[focus] || "Select a focus.";
}

function onCoach(){
  const target = el("coachTarget").value;
  const focus = el("coachFocus").value;
  const out = coachTemplate(target, focus);
  el("coachOutput").textContent = out;
  state.coach.push({ timestamp: new Date().toISOString(), target, focus, out });
}

function downloadReport(){
  const payload = {
    generatedAt: new Date().toISOString(),
    extracted: state.extracted,
    academics: state.academics,
    matches: state.matches.slice(0,10),
    coachHistory: state.coach
  };
  const blob = new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "coach-report.json";
  a.click();
  URL.revokeObjectURL(url);
}

// Interview questions bootstrap
function bootstrapInterview(jobs){
  const bank = new Map();
  jobs.forEach(j=> j.questions.forEach(q=> bank.set(q, (bank.get(q)||0)+1)) );
  const sorted = [...bank.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8).map(x=>x[0]);
  const root = el("interviewList");
  root.innerHTML = "";
  sorted.forEach(q=>{
    const d=document.createElement("div");
    d.className="cardItem";
    d.textContent=q;
    root.appendChild(d);
  });
}

// File upload
async function handleResumeFile(file){
  if(!file){ alert("Please choose a file (.txt or .pdf)."); return; }
  const ext = file.name.toLowerCase().split('.').pop();
  if(ext === "txt"){
    const text = await file.text();
    el("resumeInput").value = text;
    analyzeResume();
    return;
  }
  if(ext === "pdf"){
    if(!(window.pdfjsLib && pdfjsLib.getDocument)){ alert("PDF.js failed to load. Check your internet connection or use a .txt file."); return; }
    const buf = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({data: buf}).promise;
    let fullText = "";
    for(let p=1; p<=doc.numPages; p++){
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      fullText += textContent.items.map(it=>it.str).join(" ") + "\n";
    }
    el("resumeInput").value = fullText.trim();
    analyzeResume();
    return;
  }
  alert("Unsupported file type. Please use .txt or .pdf");
}

// Wire up
el("analyzeBtn").addEventListener("click", analyzeResume);
el("coachBtn").addEventListener("click", onCoach);
el("downloadReport").addEventListener("click", downloadReport);
el("searchBox").addEventListener("input", renderMatches);
el("locationFilter").addEventListener("change", renderMatches);
el("typeFilter").addEventListener("change", renderMatches);
el("eligibleOnly").addEventListener("change", renderMatches);
el("minCgpa").addEventListener("input", ()=>{ el("minCgpaVal").textContent = el("minCgpa").value; renderMatches();});
const reset = ()=>{ el("searchBox").value=""; el("locationFilter").value=""; el("typeFilter").value=""; el("eligibleOnly").checked=false; el("minCgpa").value=0; el("minCgpaVal").textContent="0.0"; renderMatches(); };
el("resetFilters").addEventListener("click", reset);
el("uploadBtn").addEventListener("click", ()=>{ const f = el("resumeFile").files && el("resumeFile").files[0]; handleResumeFile(f); });

init();
