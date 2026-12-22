// Spark Web's browser-side IDE.
(() => {
  const $=id=>document.getElementById(id);
  const code=$("code"),output=$("output"),frame=$("site"),terminal=$("command");
  let currentName="untitled.spk",dirty=false,engine=null,terminalEngine=null,lastElement=null,stack=[],waitingForInput=null,runVersion=0,projectFiles=[],projectContents=new Map(),spcSource="",currentSupported=true,currentKind="spk";
  const terminalSession=SparkCore.createSession();
  const keywords={let:"vars",var:"vars",print:"output",ask:"output",if:"flow",else:"flow",while:"flow",repeat:"flow",is:"flow",not:"flow",and:"flow",or:"flow",func:"func",return:"func",window:"elements",page:"elements",title:"elements",heading:"elements",text:"elements",image:"elements",link:"elements",input:"elements",container:"elements",button:"elements",on:"behavior",click:"behavior",background:"styling",style:"styling",color:"styling",size:"styling",font:"styling",align:"styling",round:"styling"};
  const escapeHTML=v=>String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  function readSource(){return code.textContent.replace(/\u00a0/g," ");}
  function caretOffset(){
    const selection=document.getSelection();
    if(!selection||!selection.anchorNode||!code.contains(selection.anchorNode))return null;
    const range=document.createRange();range.selectNodeContents(code);
    range.setEnd(selection.anchorNode,selection.anchorOffset);
    return range.toString().length;
  }
  function restoreCaret(offset){
    if(offset===null)return;
    const walker=document.createTreeWalker(code,NodeFilter.SHOW_TEXT);
    let node,last=null,remaining=offset;
    while((node=walker.nextNode())){last=node;if(remaining<=node.textContent.length)break;remaining-=node.textContent.length;}
    if(!node){node=last;if(!node){node=document.createTextNode("");code.append(node);}remaining=node.textContent.length;}
    const range=document.createRange();range.setStart(node,Math.min(remaining,node.textContent.length));range.collapse(true);
    const selection=document.getSelection();selection.removeAllRanges();selection.addRange(range);
  }
  const gutter=$("gutter");
  function numberLines(){const n=code.textContent.replace(/\n$/,"").split("\n").length;gutter.textContent=Array.from({length:n},(_,i)=>i+1).join("\n");gutter.scrollTop=code.scrollTop;}
  code.addEventListener("scroll",()=>{gutter.scrollTop=code.scrollTop;});
  function paint(){setTimeout(numberLines);
    const source=readSource(),offset=caretOffset();
    if(currentKind==="spc"&&currentSupported){try{const tokens=SparkSPC.lex(source);code.innerHTML=tokens.filter(t=>t.type!=="eof").map(t=>{const cls=t.type==="word"?"spc-command":t.type==="string"?"spc-value":t.type==="color"?"spc-color":t.type==="number"?"spc-number":t.type==="comment"?"spc-comment":t.type==="punct"?"spc-punct":"";return cls?'<span class="'+cls+'">'+escapeHTML(t.value)+'</span>':escapeHTML(t.value);}).join("");}catch(error){code.textContent=source;}restoreCaret(offset);return;}
    const parts=source.split(/(#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_]\\w*\\b|==|!=|<=|>=|[{}()[\\],;=+*/%<>!-])/g);
    code.innerHTML=parts.map(part=>{const kind=part.startsWith("#")?"com":part.startsWith('"')||part.startsWith("'")?"str":/^\\d+(?:\\.\\d+)?$/.test(part)?"num":keywords[part]||(/^(==|!=|<=|>=|[{}()[\\],;=+*/%<>!-])$/.test(part)?"op":"");return kind?'<span class="'+kind+'">'+escapeHTML(part)+'</span>':escapeHTML(part);}).join("");
    restoreCaret(offset);
  }
  function insertTextAtCaret(value){
    code.focus();
    const selection=document.getSelection();
    let range;
    if(selection&&selection.rangeCount&&code.contains(selection.anchorNode))range=selection.getRangeAt(0);
    else{range=document.createRange();range.selectNodeContents(code);range.collapse(false);}
    range.deleteContents();
    const textNode=document.createTextNode(value);range.insertNode(textNode);
    range.setStart(textNode,textNode.length);range.collapse(true);
    selection.removeAllRanges();selection.addRange(range);
    code.dispatchEvent(new Event("input",{bubbles:true}));
  }
  const hist=$("history"),ps=$("ps");
  output.addEventListener("click",()=>{if(!String(getSelection()))terminal.focus();});
  // the question box shown on the page (also copied into exported websites)
  function askBox(doc,parent,question,done){
    const make=(tag,css)=>{const el=doc.createElement(tag);el.style.cssText=css;return el;};
    const box=make("div","display:flex;flex-wrap:wrap;gap:8px;align-items:center;max-width:420px;margin:12px 0;padding:14px;border-radius:12px;background:#fff;color:#1f2937;box-shadow:0 6px 24px #0002;font:15px system-ui,sans-serif;text-align:left");
    const label=make("label","width:100%;font-weight:600"),input=make("input","flex:1;min-width:0;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font:inherit"),ok=make("button","padding:9px 16px;border:0;border-radius:8px;background:#2563eb;color:#fff;font:inherit;cursor:pointer");
    label.textContent=question;ok.textContent="OK";ok.type="button";
    ok.onclick=()=>done(input.value);input.onkeydown=e=>{if(e.key==="Enter")done(input.value);};
    box.append(label,input,ok);parent.append(box);input.focus();return box;
  }
  function log(message){hist.textContent+=String(message)+"\n";output.scrollTop=output.scrollHeight;}
  function clearPreview(){const doc=frame.contentDocument;if(!doc?.body)return;doc.body.replaceChildren();doc.body.style.cssText="font-family:Segoe UI,Arial,sans-serif;padding:24px;margin:0;min-height:100vh;box-sizing:border-box";stack=[doc.body];lastElement=null;}
  function draw({what,value,id,url,action,property}){
    const doc=frame.contentDocument;if(!doc)return;
    if(what==="page"){doc.title=value;clearPreview();return;}
    if(what==="window"||what==="title"){doc.title=value;return;}
    if(what==="container"){if(action==="start"){const box=doc.createElement("div");box.style.cssText="padding:16px;margin:12px 0;border:1px solid #ccd2dc;border-radius:10px";stack[stack.length-1].append(box);stack.push(box);lastElement=box;}else if(stack.length>1)stack.pop();return;}
    if(what==="style"){if(lastElement){lastElement.style.setProperty(property,value);if(property==="text-align"&&/^(BUTTON|IMG|INPUT)$/.test(lastElement.tagName)){lastElement.style.display="block";lastElement.style.marginLeft=value==="left"?"0":"auto";lastElement.style.marginRight=value==="right"?"0":"auto";}}return;}
    if(what==="background"){doc.body.style.background=value;return;}
    let item;
    if(what==="heading")item=doc.createElement("h1");else if(what==="text")item=doc.createElement("p");else if(what==="button")item=doc.createElement("button");else if(what==="image"){item=doc.createElement("img");item.src=value;item.alt="Spark image";item.style.maxWidth="100%";}else if(what==="link"){item=doc.createElement("a");item.href=url;item.target="_blank";item.rel="noopener noreferrer";item.textContent=value;}else if(what==="input"){item=doc.createElement("input");item.placeholder=value;item.type="text";item.style.cssText="padding:10px;border:1px solid #aaa;border-radius:6px";}else return;
    if(!["image","link","input"].includes(what))item.textContent=value;
    if(what==="button")item.style.cssText="font-size:15px;padding:10px 18px;margin:6px 0;border:0;border-radius:7px;background:#2563eb;color:white;cursor:pointer";
    if(id!==undefined)item.dataset.sparkId=String(id);
    stack[stack.length-1].append(item);lastElement=item;
  }
  frame.addEventListener("load",()=>{clearPreview();frame.contentDocument.addEventListener("click",async event=>{const target=event.target.closest("[data-spark-id]");if(!target||(!engine&&!terminalEngine))return;try{await (engine||terminalEngine).runClick(Number(target.dataset.sparkId));}catch(error){log("Error: "+error.message);}});});
  frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><title>Spark Preview</title></head><body></body></html>';
  function ask(question){
    log(question);ps.textContent="";
    return new Promise(resolve=>{let box=null;waitingForInput=answer=>{waitingForInput=null;box?.remove();ps.textContent=">";resolve(answer!==""&&!Number.isNaN(Number(answer))?Number(answer):answer);};const doc=frame.contentDocument;if(doc?.body)box=askBox(doc,stack[stack.length-1]||doc.body,question,answer=>{log(answer);waitingForInput?.(answer);});else terminal.focus();});
  }
  async function requestAI(prompt){const response=await fetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:String(prompt)})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Spark AI request failed.");return data.answer;}
  function stop(){runVersion++;engine=null;$("run").classList.remove("running");if(waitingForInput){waitingForInput("");}}
  async function run(keep){
    if(!currentSupported){log("[Unsupported file type. Open a .spk or .spc file.]");return;}if(currentKind==="spc"){try{spcSource=readSource();SparkSPC.apply(frame.contentDocument,spcSource);log("[SPC styles applied.]");}catch(error){log("SPC error: "+error.message);}return;}
    stop();const thisRun=runVersion;if(!keep)hist.textContent="";clearPreview();
    try{
      const result=await SparkCore.execute(readSource(),{print:log,ask,draw,ai:requestAI,shouldStop:()=>thisRun!==runVersion});
      if(thisRun!==runVersion)return;
      engine=result;if(spcSource){try{SparkSPC.apply(frame.contentDocument,spcSource);}catch(error){log("SPC error: "+error.message);}}$("run").classList.add("running");log("[Spark program finished]");
    }catch(error){if(thisRun!==runVersion)return;log("Error: "+error.message);if(error.at!==undefined)log("Line "+(readSource().slice(0,error.at).split("\n").length));}
  }
  function updateName(){$("filename").textContent=currentName+(dirty?" •":"");}
  function newFile(){if(dirty&&!confirm("Discard unsaved changes?"))return;code.textContent="";code.contentEditable="true";currentSupported=true;currentKind="spk";spcSource="";currentName="untitled.spk";dirty=false;updateName();paint();stop();clearPreview();hist.textContent="New Spark file.\n";}
  async function loadProjectFile(file){
    if(!file)return;
    if(dirty&&!confirm("Discard unsaved changes?"))return;
    if(!projectFiles.includes(file))projectFiles.push(file);\n    renderProjectFiles();\n    const name=file.name||"untitled",ext=name.includes(".")?name.split(".").pop().toLowerCase():"";\n    currentName=name;currentKind=ext;currentSupported=ext==="spk"||ext==="spc";dirty=false;stop();$("openFile").value="";$("openFolderInput").value="";
    if(!currentSupported){code.textContent="This file type isn't supported, try either renaming the file or opening it in a different coding language editor.";code.contentEditable="false";code.setAttribute("aria-label","Unsupported file type");}
    else{code.contentEditable="true";code.setAttribute("aria-label",ext.toUpperCase()+" code editor");const content=projectContents.has(file)?projectContents.get(file):await file.text();code.textContent=content;if(ext==="spc"){spcSource=content;try{SparkSPC.parse(SparkSPC.lex(content));if(frame.contentDocument?.body)SparkSPC.apply(frame.contentDocument,content);log("[SPC customization parsed and applied to the current preview.]");}catch(error){log("SPC error: "+error.message);}}}
    updateName();paint();hist.textContent="[Opened "+(file.webkitRelativePath||file.name)+"]\\n";
  }
  function openFile(){if(dirty&&!confirm("Discard unsaved changes?"))return;$("openFile").click();}
  $("openFile").addEventListener("change",event=>loadProjectFile(event.target.files[0]));
  function renderProjectFiles(){
    const host=$("projectFiles");host.replaceChildren();
    projectFiles.forEach(file=>{
      const item=document.createElement("button");item.type="button";item.className="file block w-full text-left text-xs";
      const ext=file.name.split(".").pop().toLowerCase();item.textContent=(ext==="spc"?"🎨 ":ext==="spk"?"⚡ ":"📄 ")+(file.webkitRelativePath?file.webkitRelativePath.split("/").slice(1).join("/"):file.name);
      item.onclick=()=>loadProjectFile(file);host.append(item);
    });
  }
  $("openFolder").onclick=()=>{if(dirty&&!confirm("Discard unsaved changes?"))return;$("openFolderInput").click();};
  $("openFolderInput").addEventListener("change",async event=>{
    projectFiles=Array.from(event.target.files||[]);projectContents.clear();spcSource="";
    for(const file of projectFiles)if(/\\.(spk|spc)$/i.test(file.name))projectContents.set(file,await file.text());
    renderProjectFiles();event.target.value="";
    if(projectFiles.length){
      hist.textContent="[Opened project folder with "+projectFiles.length+" files]\\n";
      const main=projectFiles.find(file=>file.name.toLowerCase()==="main.spk")||projectFiles.find(file=>file.name.toLowerCase().endsWith(".spk"))||projectFiles[0];
      const companion=projectFiles.find(file=>file.name.replace(/\\.[^.]+$/,"").toLowerCase()===main.name.replace(/\\.[^.]+$/,"").toLowerCase()&&file.name.toLowerCase().endsWith(".spc"));
      if(companion)spcSource=projectContents.get(companion)||"";
      await loadProjectFile(main);
    }else log("[The selected folder is empty.]");
  });
