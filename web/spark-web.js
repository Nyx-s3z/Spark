// Spark Web's browser-side IDE.
(() => {
  const $=id=>document.getElementById(id);
  const code=$("code"),output=$("output"),frame=$("site"),terminal=$("command");
  let currentName="untitled.spk",dirty=false,engine=null,terminalEngine=null,lastElement=null,stack=[],waitingForInput=null,runVersion=0,projectFiles=[],projectContents=new Map(),projectFolders=new Set(),activeFolder="",activeFile=null,spcSource="",currentSupported=true,currentKind="spk",projectDirectoryHandle=null,saveInProgress=false,saveChordTimer=null,saveChordPending=false;
  const terminalSession=SparkCore.createSession();
  const keywords={let:"vars",var:"vars",state:"vars",set:"vars",array:"vars",object:"vars",push:"vars",remove:"vars",json:"vars",storage:"vars",session:"vars",file:"vars",clipboard:"vars",length:"vars",split:"vars",print:"output",ask:"output",ai:"output",if:"flow",else:"flow",while:"flow",repeat:"flow",for:"flow",in:"flow",is:"flow",not:"flow",and:"flow",or:"flow",try:"flow",catch:"flow",await:"flow",func:"func",function:"func",return:"func",math:"func",round:"func",floor:"func",random:"func",fetch:"func",get:"func",post:"func",header:"func",websocket:"func",url:"func",auth:"func",import:"func",window:"elements",page:"elements",title:"elements",heading:"elements",text:"elements",image:"elements",link:"elements",input:"elements",container:"elements",button:"elements",icon:"elements",modal:"elements",tabs:"elements",tab:"elements",dropdown:"elements",option:"elements",checkbox:"elements",radio:"elements",component:"elements",alert:"elements",confirm:"elements",focus:"elements",enable:"elements",disable:"elements",on:"behavior",click:"behavior",delay:"behavior",show:"behavior",hide:"behavior",toggle:"behavior",navigate:"behavior",reload:"behavior",back:"behavior",forward:"behavior",key:"behavior",as:"behavior",background:"styling",style:"styling",color:"styling",size:"styling",font:"styling",align:"styling",round:"styling"};
  const escapeHTML=v=>String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  function createSparkActions(doc,win){
    const findElement=target=>{
      const value=String(target??"").trim();
      if(!value)throw new Error("Provide an element ID or CSS selector.");
      let element=doc.getElementById(value.replace(/^#/,""));
      if(!element){try{element=doc.querySelector(value);}catch{}}
      if(!element)throw new Error('Could not find "'+value+'". Use an element ID or CSS selector.');
      return element;
    };
    const findControl=target=>{
      let element=findElement(target);
      if(element.matches?.("label"))element=element.querySelector("input,select,textarea,button")||element;
      return element;
    };
    return {
      alert:message=>{if(typeof win.alert!=="function")throw new Error("Alerts are unavailable.");return win.alert(String(message));},
      confirm:message=>{if(typeof win.confirm!=="function")throw new Error("Confirm dialogs are unavailable.");return win.confirm(String(message));},
      focus:target=>{const element=findControl(target);if(typeof element.focus!=="function")throw new Error("That element cannot receive focus.");element.focus();return true;},
      enable:target=>{const element=findControl(target);if(!("disabled" in element))throw new Error("That element cannot be enabled.");element.disabled=false;return true;},
      disable:target=>{const element=findControl(target);if(!("disabled" in element))throw new Error("That element cannot be disabled.");element.disabled=true;return true;},
      navigate:path=>{const value=String(path??"").trim(),lower=value.toLowerCase();if(!value||lower.startsWith("javascript:")||lower.startsWith("data:"))throw new Error("navigate() needs a safe URL or page path.");win.location.assign(value);return true;},
      reload:()=>{win.location.reload();return true;},
      back:()=>{win.history.back();return true;},
      forward:()=>{win.history.forward();return true;}
    };
  }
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
    if(currentKind==="spc"&&currentSupported){
      try{const tokens=SparkSPC.lex(source);code.innerHTML=tokens.filter(t=>t.type!=="eof").map(t=>{const cls=t.type==="word"?"spc-command":t.type==="string"?"spc-value":t.type==="color"?"spc-color":t.type==="number"?"spc-number":t.type==="comment"?"spc-comment":t.type==="punct"?"spc-punct":"";return cls?'<span class="'+cls+'">'+escapeHTML(t.value)+'</span>':escapeHTML(t.value);}).join("");}
      catch(error){code.textContent=source;}
      restoreCaret(offset);return;
    }
    if(currentKind!=="spk"){code.textContent=source;restoreCaret(offset);return;}
    const parts=source.split(/(#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b|==|!=|<=|>=|\.|:|\[|\]|[{}()[\],;=+*/%<>!-])/g);
    code.innerHTML=parts.map(part=>{
      const kind=part.startsWith("#")?"com":part.startsWith('"')||part.startsWith("'")?"str":/^\d+(?:\.\d+)?$/.test(part)?"num":keywords[part]||(/^(==|!=|<=|>=|[{}()[\],;=+*/%<>!-])$/.test(part)||[".",":","[","]"].includes(part)?"op":"");
      return kind?'<span class="'+kind+'">'+escapeHTML(part)+'</span>':escapeHTML(part);
    }).join("");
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
  function clearPreview(){stack=[];lastElement=null;frame.srcdoc="<!doctype html><html><head><meta charset=utf-8></head><body></body></html>";}
  let terminalTabContexts=[];
  function draw({what,value,id,url,action,property,name,bind,options=[]}){
    const doc=frame.contentDocument;if(!doc)return;
    if(!stack.length)stack=[doc.body];
    const parent=stack[stack.length-1]||doc.body;
    if(what==="page"){doc.title=value;doc.body.replaceChildren();stack=[doc.body];lastElement=null;terminalTabContexts=[];return;}
    if(what==="window"||what==="title"){doc.title=value;return;}
    if(what==="background"){doc.body.style.background=value;return;}
    if(what==="container"||what==="component"){
      if(action==="start"){const box=doc.createElement("div");box.style.cssText="padding:16px;margin:12px 0;border:1px solid #ccd2dc;border-radius:12px";if(what==="component")box.dataset.sparkComponent=value;parent.append(box);stack.push(box);lastElement=box;}
      else if(stack.length>1)stack.pop();return;
    }
    if(what==="modal"){
      if(action==="start"){const overlay=doc.createElement("div");overlay.style.cssText="position:fixed;inset:0;z-index:9999;background:#1119;display:grid;place-items:center;padding:20px";const box=doc.createElement("section");box.style.cssText="width:min(560px,100%);max-height:85vh;overflow:auto;background:white;color:#171717;border-radius:16px;padding:20px;box-shadow:0 20px 70px #0005";const head=doc.createElement("header");head.style.cssText="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px";const title=doc.createElement("strong");title.textContent=value;const close=doc.createElement("button");close.type="button";close.textContent="×";close.onclick=()=>overlay.remove();head.append(title,close);const body=doc.createElement("div");box.append(head,body);overlay.append(box);parent.append(overlay);stack.push(body);lastElement=body;}
      else if(stack.length>1)stack.pop();return;
    }
    if(what==="tabs"){
      if(action==="start"){const box=doc.createElement("div"),nav=doc.createElement("div"),panels=doc.createElement("div");box.style.cssText="margin:12px 0";nav.style.cssText="display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #ddd;padding-bottom:8px";box.append(nav,panels);parent.append(box);terminalTabContexts.push({nav,panels,index:0});stack.push(panels);}
      else{if(stack.length>1)stack.pop();terminalTabContexts.pop();}return;
    }
    if(what==="tab"){
      const context=terminalTabContexts[terminalTabContexts.length-1];if(!context)return;
      if(action==="start"){const index=context.index++,button=doc.createElement("button"),panel=doc.createElement("section");button.type="button";button.textContent=value;button.style.cssText="padding:8px 14px;border:1px solid #ddd;border-radius:8px;background:#f4f4f5;cursor:pointer";panel.style.display=index===0?"block":"none";panel.style.padding="12px 0";button.onclick=()=>{Array.from(context.panels.children).forEach((child,i)=>child.style.display=i===index?"block":"none");};context.nav.append(button);context.panels.append(panel);stack.push(panel);lastElement=panel;}
      else if(stack.length>1)stack.pop();return;
    }
    if(what==="visibility"){let target=null;try{target=doc.getElementById(String(value).replace(/^#/,""))||doc.querySelector(String(value));}catch{}if(target)target.style.display=action==="show"?"":action==="hide"?"none":target.style.display==="none"?"":"none";return;}
    if(what==="style"){if(lastElement){lastElement.style.setProperty(property,value);if(property==="text-align"&&/^(BUTTON|IMG|INPUT)$/.test(lastElement.tagName)){lastElement.style.display="block";lastElement.style.marginLeft=value==="left"?"0":"auto";lastElement.style.marginRight=value==="right"?"0":"auto";}}return;}
    let item;
    if(what==="heading")item=doc.createElement("h1");
    else if(what==="text")item=doc.createElement("p");
    else if(what==="button")item=doc.createElement("button");
    else if(what==="image"){item=doc.createElement("img");item.src=value;item.alt="Spark image";item.style.maxWidth="100%";}
    else if(what==="link"){item=doc.createElement("a");item.href=url;item.target="_blank";item.rel="noopener noreferrer";item.textContent=value;}
    else if(what==="input"){item=doc.createElement("input");item.placeholder=value;item.type="text";item.style.cssText="padding:10px;border:1px solid #aaa;border-radius:7px";}
    else if(what==="icon"){item=doc.createElement("span");const icons={send:"➤",search:"⌕",home:"⌂",heart:"♥",star:"★",check:"✓",plus:"+",close:"×",settings:"⚙",user:"●",menu:"☰",arrow:"→"};item.textContent=icons[String(value).toLowerCase()]||String(value);item.setAttribute("aria-label",String(value));}
    else if(what==="checkbox"||what==="radio"){item=doc.createElement("label");item.style.cssText="display:inline-flex;align-items:center;gap:8px;margin:6px 10px 6px 0";const control=doc.createElement("input");control.type=what;control.style.accentColor="#8b5cf6";if(name)control.dataset.sparkInput=name;item.append(control,doc.createTextNode(value));}
    else if(what==="dropdown"){item=doc.createElement("label");item.style.cssText="display:flex;flex-direction:column;gap:6px;margin:10px 0";const caption=doc.createElement("span");caption.textContent=value;const select=doc.createElement("select");select.style.cssText="padding:9px;border:1px solid #aaa;border-radius:7px;background:white;color:#171717";options.forEach(option=>{const entry=doc.createElement("option");entry.value=option;entry.textContent=option;select.append(entry);});if(name)select.dataset.sparkInput=name;item.append(caption,select);}
    else return;
    if(!["image","link","input","icon","checkbox","radio","dropdown"].includes(what))item.textContent=value;
    if(what==="button"){item.type="button";item.style.cssText="font-size:15px;padding:10px 18px;margin:6px 0;border:0;border-radius:8px;background:#7c3aed;color:white;cursor:pointer";}
    if(id!==undefined)item.dataset.sparkId=String(id);
    if(name){item.id=name;item.dataset.sparkName=name;}
    if(bind)item.dataset.sparkBind=bind;
    if(what==="input"&&name)item.dataset.sparkInput=name;
    parent.append(item);lastElement=item;
    if(item.dataset.sparkId!==undefined)item.addEventListener("click",()=>terminalEngine?.runClick(Number(item.dataset.sparkId)));
    const control=item.matches("input,select")?item:item.querySelector?.("[data-spark-input]");
    if(control?.dataset.sparkInput)control.addEventListener("input",()=>terminalEngine?.runInput(control.dataset.sparkInput,control.type==="checkbox"||control.type==="radio"?control.checked:control.value));
  }
  frame.setAttribute("sandbox","allow-scripts allow-downloads allow-modals");
  window.addEventListener("message",async event=>{
    if(event.source!==frame.contentWindow||!event.data||typeof event.data!=="object")return;
    const data=event.data,reply=payload=>frame.contentWindow?.postMessage(payload,"*");
    if(data.type==="spark:print")log(data.value);
    else if(data.type==="spark:error")log("Preview error: "+data.message);
    else if(data.type==="spark:ai"){try{const answer=await requestAI(data.prompt);reply({type:"spark:ai-result",id:data.id,answer});}catch(error){reply({type:"spark:ai-result",id:data.id,error:error.message});}}
    else if(data.type==="spark:request"){try{const response=await fetch(data.url,{...data.options,credentials:"same-origin"});const body=await response.text();reply({type:"spark:request-result",id:data.id,response:{ok:response.ok,status:response.status,body}});}catch(error){reply({type:"spark:request-result",id:data.id,error:error.message});}}
    else if(data.type==="spark:storage"){try{const store=data.kind==="session"?sessionStorage:localStorage;let value=null;if(data.action==="set"){store.setItem(data.key,JSON.stringify(data.value));value=data.value;}else if(data.action==="get"){const raw=store.getItem(data.key);value=raw===null?null:JSON.parse(raw);}else if(data.action==="remove")store.removeItem(data.key);reply({type:"spark:storage-result",id:data.id,value});}catch(error){reply({type:"spark:storage-result",id:data.id,error:error.message});}}
    else if(data.type==="spark:clipboard"){try{await navigator.clipboard.writeText(String(data.value??""));reply({type:"spark:clipboard-result",id:data.id,ok:true});}catch(error){reply({type:"spark:clipboard-result",id:data.id,error:error.message});}}
  });
  frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><title>Spark Preview</title></head><body></body></html>';
  function ask(question){log(question);ps.textContent="";terminal.focus();return new Promise(resolve=>{waitingForInput=answer=>{waitingForInput=null;ps.textContent=">";resolve(answer!==""&&!Number.isNaN(Number(answer))?Number(answer):answer);};});}
  async function requestAI(prompt){const response=await fetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:String(prompt)})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Spark AI request failed.");return data.answer;}
  function stop(){runVersion++;try{frame.contentWindow.postMessage({type:"spark:stop"},"*");}catch{}engine=null;$("run").classList.remove("running");if(waitingForInput){waitingForInput("");}}
  async function run(keep){
    if(!currentSupported){log("[Unsupported file type. Open a supported text file.]");return;}
    if(currentKind==="spc"){try{spcSource=readSource();SparkSPC.apply(document,spcSource);log("[SPC styles applied.]");}catch(error){log("SPC error: "+error.message);}return;}
    if(!["spk","js","mjs"].includes(currentKind)){log("[Open a .spk, .js, or .mjs project file to run it.]");return;}
    stop();const thisRun=runVersion;if(!keep)hist.textContent="";
    try{const sources=getProjectSources(),spk=currentKind==="spk"?readSource():sources.spk;if(!spk){log("[No .spk file found in this project. Open or add one first.]");return;}const scripts=await getProjectScripts(),modules=await getProjectModules();if(thisRun!==runVersion)return;const css=compileSPCCSS(sources.spc||spcSource);frame.srcdoc=await buildWebsiteHTML(spk,css,scripts,modules);$("run").classList.add("running");log("[Spark program and "+scripts.length+" JavaScript file(s) started in the isolated preview.]");}
    catch(error){if(thisRun!==runVersion)return;log("Run error: "+error.message);}
  }
  function createVirtualProjectFile(path,source,type="text/plain"){
    const clean=cleanProjectPath(path),name=clean.split("/").pop();
    const file=new File([source],name,{type});
    Object.defineProperty(file,"sparkPath",{value:clean,configurable:true});
    projectFiles.push(file);projectContents.set(file,source);
    return file;
  }
  function uniqueProjectPath(name){
    const clean=cleanProjectPath(name);
    const requested=activeFolder&&!clean.includes("/")?activeFolder+"/"+clean:clean;
    if(!projectFiles.some(file=>projectPath(file)===requested))return requested;
    const slash=requested.lastIndexOf("/"),directory=slash>=0?requested.slice(0,slash+1):"",filename=requested.slice(slash+1);
    const dot=filename.lastIndexOf("."),stem=dot>0?filename.slice(0,dot):filename,extension=dot>0?filename.slice(dot):"";
    let suffix=2,candidate;
    do{candidate=directory+stem+"-"+suffix++ +extension;}while(projectFiles.some(file=>projectPath(file)===candidate));
    return candidate;
  }
  function syncActiveFile(){
    if(!currentSupported)return null;
    const source=readSource();
    if(!activeFile){
      const path=uniqueProjectPath(currentName);
      activeFile=createVirtualProjectFile(path,source);
      renderProjectFiles();
    }else if(!projectFiles.includes(activeFile))projectFiles.push(activeFile);
    projectContents.set(activeFile,source);
    if(currentKind==="spc")spcSource=source;
    return activeFile;
  }
  function updateName(){
    $("filename").textContent=currentName+(dirty?" •":"");
    const state=$("saveState");
    if(state)state.textContent=dirty?"In memory · edited":projectDirectoryHandle?("Saved to "+projectDirectoryHandle.name):"In memory · not saved to disk";
  }
  function newFile(){
    syncActiveFile();
    const file=createVirtualProjectFile(uniqueProjectPath("untitled.spk"),"");
    stop();clearPreview();loadProjectFile(file);
    hist.textContent="New Spark file.\\n";
  }
  function newSpcFile(){
    syncActiveFile();
    const source="# Spark Customization\\ntheme \"light\"\\nbackground \"#ffffff\"\\ncolor \"#222222\"\\nfont \"Nunito\"\\n";
    const file=createVirtualProjectFile(uniqueProjectPath("untitled.spc"),source);
    stop();loadProjectFile(file);
    hist.textContent="New SPC customization file.\\n";
  }
  function newJsFile(){
    syncActiveFile();
    const source="// JavaScript for your Spark website\\nSpark.onReady(() => {\\n  // Your code runs after the Spark page is rendered.\\n});\\n";
    const file=createVirtualProjectFile(uniqueProjectPath("untitled.js"),source,"text/javascript");
    stop();loadProjectFile(file);
    hist.textContent="New JavaScript project file. Pair it with an SPK page to add browser interactions.\\n";
  }
  async function loadProjectFile(file){
    if(!file)return;
    if(file===activeFile){syncActiveFile();return;}
    syncActiveFile();
    if(!projectFiles.includes(file))projectFiles.push(file);
    renderProjectFiles();
    const name=file.name||"untitled",ext=name.includes(".")?name.split(".").pop().toLowerCase():"";
    currentName=name;currentKind=ext;currentSupported=ext==="spk"||ext==="spc"||["js","mjs","cjs","html","htm","css","json","txt","md","xml","svg","ts","tsx","jsx","py","java","c","cpp","h","hpp","sh","yaml","yml","toml","env","sql"].includes(ext);activeFile=file;activeFolder=projectPath(file).split("/").slice(0,-1).join("/");dirty=false;stop();$("openFile").value="";$("openFolderInput").value="";
    if(!currentSupported){code.textContent="This file type isn't supported, try either renaming the file or opening it in a different coding language editor.";code.contentEditable="false";code.setAttribute("aria-label","Unsupported file type");}
    else{code.contentEditable="true";code.setAttribute("aria-label",ext.toUpperCase()+" code editor");const content=projectContents.has(file)?projectContents.get(file):await file.text();code.textContent=content;projectContents.set(file,content);if(ext==="spc"){spcSource=content;try{SparkSPC.apply(document,content);}catch(error){log("SPC error: "+error.message);}}else spcSource="";}
    updateName();paint();hist.textContent="[Opened "+(file.webkitRelativePath||file.name)+"]\\n";
  }
  function openFile(){projectDirectoryHandle=null;$("openFile").click();} 
  function openFileModal(){$("fileModal").hidden=false;document.body.classList.add("export-open");$("closeFileModal").focus();}
  function closeFileModal(){$("fileModal").hidden=true;document.body.classList.remove("export-open");}
  $("openNew").onclick=openFileModal;$("closeFileModal").onclick=closeFileModal;
  $("fileModal").addEventListener("click",event=>{if(event.target===$("fileModal"))closeFileModal();});
  $("newSpkChoice").onclick=()=>{closeFileModal();newFile();};
  $("newSpcChoice").onclick=()=>{closeFileModal();newSpcFile();};
  $("newJsChoice").onclick=()=>{closeFileModal();newJsFile();};
  $("openFolderChoice").onclick=()=>{closeFileModal();$("openFolderInput").click();};
  $("openFileChoice").onclick=()=>{closeFileModal();openFile();};

  $("openFile").addEventListener("change",event=>loadProjectFile(event.target.files[0]));
  function projectPath(file){return file.sparkPath||(file.webkitRelativePath?file.webkitRelativePath.split("/").slice(1).join("/"):file.name);}
  function renderProjectFiles(){
    const host=$("projectFiles");host.replaceChildren();
    projectFiles.forEach(file=>{let parent="";for(const part of projectPath(file).split("/").slice(0,-1)){parent=parent?parent+"/"+part:part;projectFolders.add(parent);}});
    Array.from(projectFolders).sort((a,b)=>a.split("/").length-b.split("/").length||a.localeCompare(b)).forEach(path=>{
      const item=document.createElement("button");item.type="button";item.className="file block w-full text-left text-xs";item.style.paddingLeft=(10+(path.split("/").length-1)*12)+"px";
      item.textContent=(activeFolder===path?"▾ ":"▸ ")+"📁 "+path.split("/").pop();item.onclick=()=>{activeFolder=activeFolder===path?"":path;renderProjectFiles();};host.append(item);
    });
    projectFiles.forEach(file=>{const item=document.createElement("button");item.type="button";item.className="file block w-full text-left text-xs";
      const ext=file.name.split(".").pop().toLowerCase(),path=projectPath(file);item.style.paddingLeft=(12+(path.split("/").length-1)*12)+"px";
      item.textContent=(ext==="spc"?"🎨 ":ext==="spk"?"⚡ ":/^(png|jpe?g|gif|webp|svg|ico)$/i.test(ext)?"🖼️ ":"📄 ")+path.split("/").pop();item.title=path;item.onclick=()=>loadProjectFile(file);host.append(item);});
  }
  function cleanProjectPath(value){return value.trim().replaceAll(String.fromCharCode(92),"/").split("/").filter(Boolean).join("/");}
  function createProjectFile(){
    syncActiveFile();
    const entered=prompt("New file name (include its extension):","main.js");if(!entered)return;
    const name=cleanProjectPath(entered);if(!name||name.split("/").some(part=>part===".."||part==="."))return;
    const path=activeFolder?activeFolder+"/"+name:name;if(projectFiles.some(file=>projectPath(file)===path)){log("[That file already exists.]");return;}
    const file=new File([""],name.split("/").pop(),{type:"text/plain"});Object.defineProperty(file,"sparkPath",{value:path});
    projectFiles.push(file);projectContents.set(file,"");renderProjectFiles();loadProjectFile(file);$("addProjectMenu").classList.add("hidden");
  }
  function createProjectFolder(){
    const entered=prompt("New folder name:","components");if(!entered)return;
    const name=cleanProjectPath(entered);if(!name||name.split("/").some(part=>part===".."||part==="."))return;
    activeFolder=activeFolder?activeFolder+"/"+name:name;let folder="";for(const part of activeFolder.split("/")){folder=folder?folder+"/"+part:part;projectFolders.add(folder);}
    renderProjectFiles();$("addProjectMenu").classList.add("hidden");log("[Created folder "+activeFolder+"]");
  }
  async function importProjectFiles(files){
    syncActiveFile();
    let added=0;
    for(const file of files){
      const path=activeFolder?activeFolder+"/"+file.name:file.name;
      if(projectFiles.some(existing=>projectPath(existing)===path))continue;
      Object.defineProperty(file,"sparkPath",{value:path,configurable:true});
      projectFiles.push(file);added++;
      if(/\\.(spk|spc|js|mjs|json|css|html|txt)$/i.test(file.name))projectContents.set(file,await file.text());
    }
    renderProjectFiles();$("addProjectMenu").classList.add("hidden");log("[Added "+added+" file(s) to the project.]");
  }
  $("addProjectBtn").onclick=()=>$("addProjectMenu").classList.toggle("hidden");
  $("createProjectFile").onclick=createProjectFile;$("createProjectFolder").onclick=createProjectFolder;
  $("importProjectFiles").onclick=()=>{$("addProjectMenu").classList.add("hidden");$("addFilesInput").click();};
  $("addFilesInput").addEventListener("change",event=>{importProjectFiles(Array.from(event.target.files||[]));event.target.value="";});
  document.addEventListener("click",event=>{if(!$("addProjectBtn").contains(event.target)&&!$("addProjectMenu").contains(event.target))$("addProjectMenu").classList.add("hidden");});
  
  $("openFolderInput").addEventListener("change",async event=>{
    projectFiles=Array.from(event.target.files||[]);projectContents.clear();projectFolders.clear();activeFolder="";spcSource="";projectDirectoryHandle=null;activeFile=null;currentSupported=false;
    for(const file of projectFiles)if(/\.(spk|spc)$/i.test(file.name))projectContents.set(file,await file.text());
    renderProjectFiles();event.target.value="";
    if(projectFiles.length){hist.textContent="[Opened project folder with "+projectFiles.length+" files]\\n";const main=projectFiles.find(file=>file.name.toLowerCase()==="main.spk")||projectFiles.find(file=>file.name.toLowerCase().endsWith(".spk"))||projectFiles[0];const companion=projectFiles.find(file=>projectPath(file).replace(/\.[^.]+$/,"").toLowerCase()===projectPath(main).replace(/\.[^.]+$/,"").toLowerCase()&&file.name.toLowerCase().endsWith(".spc"));if(companion)spcSource=projectContents.get(companion)||"";await loadProjectFile(main);}
    else log("[The selected folder is empty.]");
  });

  function projectFileText(file){
    if(file===activeFile&&currentSupported)return readSource();
    return projectContents.get(file)??"";
  }
  function getProjectSources(){
    syncActiveFile();
    const activePath=activeFile?projectPath(activeFile):currentName;
    const basePath=activePath.replace(/\.[^.]+$/,"").toLowerCase();
    const sparkFiles=projectFiles.filter(file=>file.name.split(".").pop().toLowerCase()==="spk");
    const styleFiles=projectFiles.filter(file=>file.name.split(".").pop().toLowerCase()==="spc");
    let spk=currentKind==="spk"?readSource():"";
    if(!spk){
      const matching=sparkFiles.find(file=>projectPath(file).replace(/\.[^.]+$/,"").toLowerCase()===basePath);
      const fallback=sparkFiles.find(file=>file.name.toLowerCase()==="main.spk")||sparkFiles[0];
      if(matching||fallback)spk=projectFileText(matching||fallback);
    }
    let spc=currentKind==="spc"?readSource():"";
    if(!spc){
      const matching=styleFiles.find(file=>projectPath(file).replace(/\.[^.]+$/,"").toLowerCase()===basePath);
      if(matching||styleFiles[0])spc=projectFileText(matching||styleFiles[0]);
    }
    return {spk,spc};
  }
  async function getProjectScripts(){const scripts=[];for(const file of projectFiles){const ext=file.name.split(".").pop().toLowerCase();if(ext!=="js"&&ext!=="mjs")continue;const codeText=file===activeFile?readSource():(projectContents.has(file)?projectContents.get(file):await file.text());projectContents.set(file,codeText);scripts.push({path:projectPath(file),type:ext==="mjs"?"module":"classic",code:codeText});}scripts.sort((a,b)=>a.path.localeCompare(b.path));return scripts;}
  async function getProjectModules(){const modules={};for(const file of projectFiles){if(file.name.split(".").pop().toLowerCase()!=="spk")continue;const path=projectPath(file),codeText=file===activeFile?readSource():(projectContents.has(file)?projectContents.get(file):await file.text());projectContents.set(file,codeText);modules[path]=codeText;}return modules;}
  function compileSPCCSS(source){
    if(!source)return "";
    const doc=document.implementation.createHTMLDocument("SPC export");
    const result=SparkSPC.apply(doc,source);
    return result.css||"";
  }
  async function buildWebsiteHTML(source,spcCss,scripts=[],modules={}){
    const coreResponse=await fetch(new URL("spark-core.js",document.baseURI));
    if(!coreResponse.ok)throw new Error("Could not load Spark runtime ("+coreResponse.status+").");
    const coreCode=await coreResponse.text();
    const runtime=String.raw`(function(){
      const source=__SPARK_SOURCE__,moduleSources=__SPARK_MODULES__;
      let stopped=false,engine=null;
      window.addEventListener("message",event=>{if(event.source===window.parent&&event.data?.type==="spark:stop")stopped=true;});
      window.addEventListener("error",event=>{if(window.parent!==window)window.parent.postMessage({type:"spark:error",message:event.message},"*");});
      const root=document.body;let stack=[root],last=null,tabContexts=[];
      document.body.style.cssText="margin:0;padding:24px;min-height:100vh;box-sizing:border-box;font-family:system-ui,Arial,sans-serif";
      function draw({what,value,id,url,action,property,name,bind,options=[]}){
        const parent=stack[stack.length-1]||root;
        if(what==="page"){document.title=value;root.replaceChildren();stack=[root];last=null;tabContexts=[];return;}
        if(what==="title"||what==="window"){document.title=value;return;}
        if(what==="background"){root.style.background=value;return;}
        if(what==="container"||what==="component"){
          if(action==="start"){const box=document.createElement("div");box.style.cssText="padding:16px;margin:12px 0;border:1px solid #ccd2dc;border-radius:12px";if(what==="component")box.dataset.sparkComponent=value;parent.append(box);stack.push(box);last=box;}
          else if(stack.length>1)stack.pop();return;
        }
        if(what==="modal"){
          if(action==="start"){const overlay=document.createElement("div");overlay.style.cssText="position:fixed;inset:0;z-index:9999;background:#1119;display:grid;place-items:center;padding:20px";const box=document.createElement("section");box.style.cssText="width:min(560px,100%);max-height:85vh;overflow:auto;background:white;color:#171717;border-radius:16px;padding:20px;box-shadow:0 20px 70px #0005";const head=document.createElement("header");head.style.cssText="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px";const title=document.createElement("strong");title.textContent=value;const close=document.createElement("button");close.type="button";close.textContent="×";close.onclick=()=>overlay.remove();head.append(title,close);const body=document.createElement("div");box.append(head,body);overlay.append(box);parent.append(overlay);stack.push(body);last=body;}
          else if(stack.length>1)stack.pop();return;
        }
        if(what==="tabs"){
          if(action==="start"){const box=document.createElement("div"),nav=document.createElement("div"),panels=document.createElement("div");box.style.cssText="margin:12px 0";nav.style.cssText="display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #ddd;padding-bottom:8px";box.append(nav,panels);parent.append(box);tabContexts.push({nav,panels,index:0});stack.push(panels);}
          else{if(stack.length>1)stack.pop();tabContexts.pop();}return;
        }
        if(what==="tab"){
          const context=tabContexts[tabContexts.length-1];if(!context)return;
          if(action==="start"){const index=context.index++,button=document.createElement("button"),panel=document.createElement("section");button.type="button";button.textContent=value;button.style.cssText="padding:8px 14px;border:1px solid #ddd;border-radius:8px;background:#f4f4f5;cursor:pointer";panel.style.display=index===0?"block":"none";panel.style.padding="12px 0";button.onclick=()=>{Array.from(context.panels.children).forEach((child,i)=>child.style.display=i===index?"block":"none");};context.nav.append(button);context.panels.append(panel);stack.push(panel);last=panel;}
          else if(stack.length>1)stack.pop();return;
        }
        if(what==="visibility"){let target=null;try{target=document.getElementById(String(value).replace(/^#/,""))||document.querySelector(String(value));}catch{}if(target)target.style.display=action==="show"?"":action==="hide"?"none":target.style.display==="none"?"":"none";return;}
        if(what==="style"){if(last){last.style.setProperty(property,value);if(property==="text-align"&&/^(BUTTON|IMG|INPUT)$/.test(last.tagName)){last.style.display="block";last.style.marginLeft=value==="left"?"0":"auto";last.style.marginRight=value==="right"?"0":"auto";}}return;}
        let el;
        if(what==="heading")el=document.createElement("h1");
        else if(what==="text")el=document.createElement("p");
        else if(what==="button")el=document.createElement("button");
        else if(what==="image"){el=document.createElement("img");el.src=value;el.alt="";}
        else if(what==="link"){el=document.createElement("a");el.href=url;el.textContent=value;el.target="_blank";el.rel="noopener noreferrer";}
        else if(what==="input"){el=document.createElement("input");el.placeholder=value;el.type="text";}
        else if(what==="icon"){el=document.createElement("span");const icons={send:"➤",search:"⌕",home:"⌂",heart:"♥",star:"★",check:"✓",plus:"+",close:"×",settings:"⚙",user:"●",menu:"☰",arrow:"→"};el.textContent=icons[String(value).toLowerCase()]||String(value);el.setAttribute("aria-label",String(value));}
        else if(what==="checkbox"||what==="radio"){el=document.createElement("label");el.style.cssText="display:inline-flex;align-items:center;gap:8px;margin:6px 10px 6px 0";const control=document.createElement("input");control.type=what;control.style.accentColor="#8b5cf6";if(name)control.dataset.sparkInput=name;el.append(control,document.createTextNode(value));}
        else if(what==="dropdown"){el=document.createElement("label");el.style.cssText="display:flex;flex-direction:column;gap:6px;margin:10px 0";const caption=document.createElement("span");caption.textContent=value;const select=document.createElement("select");select.style.cssText="padding:9px;border:1px solid #aaa;border-radius:7px;background:white;color:#171717";options.forEach(option=>{const entry=document.createElement("option");entry.value=option;entry.textContent=option;select.append(entry);});if(name)select.dataset.sparkInput=name;el.append(caption,select);}
        else return;
        if(!["image","link","input","icon","checkbox","radio","dropdown"].includes(what))el.textContent=value;
        if(what==="button"){el.type="button";el.style.cssText="padding:10px 18px;margin:6px 0;border:0;border-radius:7px;background:#7c3aed;color:white;cursor:pointer";}
        if(id!==undefined)el.dataset.sparkId=String(id);
        if(name){el.id=name;el.dataset.sparkName=name;}
        if(bind)el.dataset.sparkBind=bind;
        if(what==="input"&&name)el.dataset.sparkInput=name;
        parent.append(el);last=el;
      }
      function parentCall(type,payload){
        if(window.parent===window)return Promise.reject(new Error("No parent window is available."));
        const id=Math.random().toString(36).slice(2);
        return new Promise((resolve,reject)=>{
          const expected=type+"-result";
          const receive=event=>{if(event.source!==window.parent||event.data?.type!==expected||event.data.id!==id)return;window.removeEventListener("message",receive);event.data.error?reject(new Error(event.data.error)):resolve(event.data);};
          window.addEventListener("message",receive);window.parent.postMessage({type,id,...payload},"*");
        });
      }
      async function proxiedRequest(url,options={}){
        if(window.parent===window)return fetch(url,{...options,credentials:options.credentials||"same-origin"});
        const result=await parentCall("spark:request",{url:String(url),options});
        const data=result.response||{};
        return {ok:data.ok,status:data.status,text:async()=>data.body||"",json:async()=>JSON.parse(data.body||"null")};
      }
      async function storage(action,kind,key,value){
        if(window.parent!==window){const result=await parentCall("spark:storage",{action,kind,key,value});return result.value;}
        const store=kind==="session"?sessionStorage:localStorage;
        if(action==="set"){store.setItem(key,JSON.stringify(value));return value;}
        if(action==="get"){const raw=store.getItem(key);return raw===null?null:JSON.parse(raw);}
        if(action==="remove"){store.removeItem(key);return null;}
      }
      async function copy(text){
        if(window.parent!==window){await parentCall("spark:clipboard",{value:text});return true;}
        await navigator.clipboard.writeText(text);return true;
      }
      function readFile(){
        return new Promise(resolve=>{const picker=document.createElement("input");picker.type="file";picker.hidden=true;picker.onchange=async()=>{const file=picker.files?.[0];resolve(file?await file.text():null);picker.remove();};document.body.append(picker);picker.click();});
      }
      function writeFile(name,content){
        const blob=new Blob([content],{type:"text/plain;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");
        link.href=url;link.download=name||"spark-export.txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);return true;
      }
      const host={
        ...createSparkActions(document,window),
        print:value=>{console.log(value);if(window.parent!==window)window.parent.postMessage({type:"spark:print",value:String(value)},"*");},
        ask:question=>new Promise(resolve=>{const box=askBox(document,stack[stack.length-1],question,answer=>{box.remove();resolve(answer!==""&&!Number.isNaN(Number(answer))?Number(answer):answer);});}),
        draw,
        ai:async prompt=>{if(window.parent!==window){const id=Math.random().toString(36).slice(2);return await new Promise((resolve,reject)=>{const receive=event=>{if(event.source!==window.parent||event.data?.type!=="spark:ai-result"||event.data.id!==id)return;window.removeEventListener("message",receive);event.data.error?reject(new Error(event.data.error)):resolve(event.data.answer);};window.addEventListener("message",receive);window.parent.postMessage({type:"spark:ai",id,prompt:String(prompt)},"*");});}const response=await fetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:String(prompt)})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Spark AI request failed.");return data.answer;},
        request:proxiedRequest,storage,clipboard:copy,readFile,writeFile,
        importSource:async path=>{if(Object.prototype.hasOwnProperty.call(moduleSources,path))return moduleSources[path];const response=await fetch(path);if(!response.ok)throw new Error("Could not load module "+path+" ("+response.status+").");return await response.text();},
        updateState:(name,value)=>document.querySelectorAll("[data-spark-bind]").forEach(el=>{if(el.dataset.sparkBind===name){if(el.matches("input,select,textarea"))el.value=String(value);else el.textContent=String(value);}}),
        shouldStop:()=>stopped
      };
      SparkCore.execute(source,host).then(async result=>{
        engine=result;
        document.addEventListener("click",event=>{const el=event.target.closest("[data-spark-id]");if(el&&engine)engine.runClick(Number(el.dataset.sparkId)).catch(error=>console.error(error));});
        document.addEventListener("input",event=>{const el=event.target.closest("[data-spark-input]");if(el&&engine){const value=el.type==="checkbox"||el.type==="radio"?el.checked:el.value;engine.runInput(el.dataset.sparkInput,value).catch(error=>console.error(error));}});
        document.addEventListener("keydown",event=>{if(engine)engine.runKey(event.key).catch(error=>console.error(error));});
        window.Spark={version:"1.1",ready:true,log:value=>{console.log(value);if(window.parent!==window)window.parent.postMessage({type:"spark:print",value:String(value)},"*");},onReady:callback=>{if(typeof callback==="function")callback();}};
        window.dispatchEvent(new CustomEvent("spark:ready",{detail:{version:"1.1"}}));
        for(const item of __SPARK_SCRIPTS__){await new Promise(resolve=>{const script=document.createElement("script");if(item.type==="module")script.type="module";if(item.src){script.src=item.src;script.async=false;}else script.textContent=item.code;script.onload=resolve;script.onerror=()=>{console.error("JavaScript file failed: "+item.path);resolve();};document.body.append(script);if(!item.src&&item.type!=="module")resolve();});}
      }).catch(error=>{const pre=document.createElement("pre");pre.textContent="Spark error: "+error.message;root.append(pre);if(window.parent!==window)window.parent.postMessage({type:"spark:error",message:error.message},"*");console.error(error);});
    })();`;
    const safeScripts=JSON.stringify(scripts).replace(/</g,"\\u003c");
    const safeModules=JSON.stringify(modules).replace(/</g,"\\u003c");
    const boot=askBox.toString()+";"+createSparkActions.toString()+";"+runtime.replace("__SPARK_SOURCE__",()=>JSON.stringify(source)).replace("__SPARK_SCRIPTS__",()=>safeScripts).replace("__SPARK_MODULES__",()=>safeModules);
    const safeCore=coreCode.split("</script").join("<\\/script"),safeBoot=boot.split("</script").join("<\\/script");
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spark Website</title><style>body{color:#222}img{max-width:100%;height:auto}input,select{padding:10px;border:1px solid #aaa;border-radius:6px}a{color:#2563eb}</style><style>'+spcCss+'</style></head><body><script>'+safeCore+'</script><script>'+safeBoot+'</script></body></html>';
  }
  function downloadBlob(blob,name){
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function crc32(bytes){
    let crc=-1;
    for(const byte of bytes){crc^=byte;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    return (crc^-1)>>>0;
  }
  function makeZip(files){
    const enc=new TextEncoder(),local=[],central=[];let offset=0;
    const u16=n=>[n&255,(n>>>8)&255],u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
    for(const file of files){
      const name=enc.encode(file.name),data=file.bytes instanceof Uint8Array?file.bytes:new Uint8Array(file.bytes),crc=crc32(data);
      const header=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...name]);
      local.push(header,data);
      const dir=new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...name]);
      central.push(dir);offset+=header.length+data.length;
    }
    const centralSize=central.reduce((n,x)=>n+x.length,0),end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(centralSize),...u32(offset),...u16(0)]);
    return new Blob([...local,...central,end],{type:"application/zip"});
  }
  function projectExportName(){return currentName.replace(/\.[^.]+$/,"")||"spark-project";}
  async function collectProjectFiles(spk,spc,html,css){
    const files=[],seen=new Set(),base=projectExportName();
    for(const file of projectFiles){
      const path=projectPath(file);if(!path||seen.has(path))continue;seen.add(path);
      const content=file===activeFile?readSource():projectContents.get(file);
      files.push({name:path,bytes:content!==undefined?new TextEncoder().encode(content):new Uint8Array(await file.arrayBuffer())});
    }
    if(currentKind==="spk"&&!seen.has(currentName))files.push({name:currentName,bytes:new TextEncoder().encode(spk)});
    if(currentKind==="spc"&&!seen.has(currentName))files.push({name:currentName,bytes:new TextEncoder().encode(spc)});
    if(spc&&!Array.from(seen).some(path=>path.toLowerCase()===base.toLowerCase()+".spc"))files.push({name:base+".spc",bytes:new TextEncoder().encode(spc)});
    if(spk&&!Array.from(seen).some(path=>path.toLowerCase()===base.toLowerCase()+".spk"))files.push({name:base+".spk",bytes:new TextEncoder().encode(spk)});
    files.push({name:"index.html",bytes:new TextEncoder().encode(html)});
    files.push({name:"styles.css",bytes:new TextEncoder().encode(css)});
    return files;
  }
  async function exportChoice(choice){
    const {spk,spc}=getProjectSources(),base=projectExportName();
    if(choice==="html"){
      if(!spk){log("[Open a .spk file to export HTML.]");return;}
      const css=compileSPCCSS(spc),scripts=await getProjectScripts(),modules=await getProjectModules(),html=await buildWebsiteHTML(spk,css,scripts,modules);
      downloadBlob(new Blob([html],{type:"text/html;charset=utf-8"}),base+".html");
      log("[Exported "+base+".html]");return;
    }
    if(choice==="css"){
      if(!spc){log("[Open a .spc file or a project containing one to export CSS.]");return;}
      const css=compileSPCCSS(spc);
      downloadBlob(new Blob([css],{type:"text/css;charset=utf-8"}),base+".css");
      log("[Exported "+base+".css]");return;
    }
    if(!spk||!spc){log("[Exporting both requires a matching .spk and .spc file.]");return;}
    const css=compileSPCCSS(spc),scripts=await getProjectScripts(),modules=await getProjectModules(),runtimeScripts=scripts.map(({path,type})=>({path,type,src:path})),html=await buildWebsiteHTML(spk,css,runtimeScripts,modules);
    let folderRequest=null;
    if(choice==="folder"&&window.showDirectoryPicker){
      try{folderRequest=window.showDirectoryPicker({mode:"readwrite"});}
      catch(error){log("[Folder export unavailable; downloading a ZIP instead.]");}
    }
    const files=await collectProjectFiles(spk,spc,html,css);
    if(folderRequest){
      try{
        const root=await folderRequest;
        for(const file of files){
          const parts=file.name.split("/");let dir=root;
          for(const part of parts.slice(0,-1))dir=await dir.getDirectoryHandle(part,{create:true});
          const handle=await dir.getFileHandle(parts[parts.length-1],{create:true}),w=await handle.createWritable();
          await w.write(file.bytes);await w.close();
        }
        log("[Exported project folder with "+files.length+" files.]");return;
      }catch(error){if(error.name==="AbortError"){log("[Folder export cancelled.]");return;}log("[Folder export unavailable; downloading a ZIP instead.]");}
    }
    downloadBlob(makeZip(files),base+".zip");
    log("[Exported project ZIP with "+files.length+" files.]");
  }
  function openExportModal(){
    const modal=$("exportModal"),{spk,spc}=getProjectSources();
    $("exportHtml").disabled=!spk;$("exportCss").disabled=!spc;
    $("exportZip").disabled=!(spk&&spc);$("exportFolder").disabled=!(spk&&spc);
    modal.hidden=false;document.body.classList.add("export-open");
    $("closeExport").focus();
  }
  function closeExportModal(){
    $("exportModal").hidden=true;document.body.classList.remove("export-open");
  }
  async function saveFile(){
    if(saveInProgress)return;
    syncActiveFile();
    if(!window.showDirectoryPicker){log("[Saving directly to folders requires a supported desktop browser such as Chrome or Edge. Use Export as a fallback.]");return;}
    saveInProgress=true;
    try{
      // The picker is opened directly from the Save click so the browser can grant folder access.
      if(!projectDirectoryHandle){
        try{projectDirectoryHandle=await window.showDirectoryPicker({mode:"readwrite"});}
        catch(error){if(error.name==="AbortError"){log("[Save cancelled.]");return;}throw error;}
      }
      let permission=await projectDirectoryHandle.queryPermission({mode:"readwrite"});
      if(permission!=="granted")permission=await projectDirectoryHandle.requestPermission({mode:"readwrite"});
      if(permission!=="granted"){log("[Folder permission was not granted. Nothing was saved.]");return;}

      // New SPK files are added to the project when first saved.
      if(!activeFile){
        const virtualFile=new File([readSource()],currentName,{type:"text/plain"});
        Object.defineProperty(virtualFile,"sparkPath",{value:activeFolder?activeFolder+"/"+currentName:currentName,configurable:true});
        projectFiles.push(virtualFile);activeFile=virtualFile;
      }
      if(currentSupported)projectContents.set(activeFile,readSource());

      const entries=[],seen=new Set(),folders=new Set(projectFolders);
      for(const file of projectFiles){
        const path=projectPath(file);
        if(!path||seen.has(path))continue;
        const parts=path.replaceAll(String.fromCharCode(92),"/").split("/").filter(Boolean);
        if(!parts.length||parts.some(part=>part==="."||part===".."))throw new Error("Unsafe project path: "+path);
        let parent="";
        for(const part of parts.slice(0,-1)){parent=parent?parent+"/"+part:part;folders.add(parent);}
        const content=file===activeFile&&currentSupported?readSource():(projectContents.has(file)?projectContents.get(file):null);
        const bytes=content!==null?new TextEncoder().encode(content):new Uint8Array(await file.arrayBuffer());
        entries.push({path:parts.join("/"),bytes});seen.add(path);
      }

      // Preserve folders even when they are currently empty.
      for(const folder of Array.from(folders).sort((a,b)=>a.split("/").length-b.split("/").length)){
        const parts=folder.split("/").filter(Boolean);
        if(!parts.length||parts.some(part=>part==="."||part===".."))continue;
        let dir=projectDirectoryHandle;
        for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});
      }

      for(const entry of entries){
        const parts=entry.path.split("/");
        let dir=projectDirectoryHandle;
        for(const part of parts.slice(0,-1))dir=await dir.getDirectoryHandle(part,{create:true});
        const handle=await dir.getFileHandle(parts[parts.length-1],{create:true});
        const writable=await handle.createWritable();
        await writable.write(entry.bytes);
        await writable.close();
      }

      dirty=false;
      updateName();
      renderProjectFiles();
      log("[Saved "+entries.length+" project file(s) to "+projectDirectoryHandle.name+".]");
    }catch(error){
      log("[Save failed: "+(error&&error.message?error.message:String(error))+" ]");
      updateName();
    }finally{
      saveInProgress=false;
    }
  }
  async function terminalCommand(value){
    const command=value.trim();
    if(!command)return;
    const [first,second="",...rest]=command.toLowerCase().split(/\s+/),spk=first==="spk";
    if(/^\/?(help|clear|cls|run|stop)$/.test(first)||spk){
      const action=spk?second:first.replace("/","");
      if(action==="clear"||action==="cls"){hist.textContent="";return;}
      log("> "+command);
      if(action==="help")log("Spark Terminal commands:\n  spk start [file.spk]  Run your program\n  spk finish            Stop the running program\n  spk stop              Same as spk finish\n  clear                 Clear the terminal");
      else if(action==="start"||action==="run"){
        const name=rest.join(" ");
        if(name&&name!==currentName.toLowerCase())log("Could not find "+name+". Use Open to load it first.");
        else await run(true);
      }else if(action==="stop"||action==="finish"){stop();log("[Spark program stopped]");}
      else log("Usage: spk start [file.spk]  |  spk finish  |  spk stop");
      return;
    }
    log("> "+command);
    try{
      const result=await SparkCore.execute(command,{...createSparkActions(document,window),print:log,ask,draw,ai:requestAI,shouldStop:()=>false},terminalSession);
      terminalEngine=result;
    }catch(error){log("Error: "+error.message);}
  }
  terminal.addEventListener("keydown",event=>{
    if(event.ctrlKey&&event.key.toLowerCase()==="c"&&terminal.selectionStart===terminal.selectionEnd){event.preventDefault();stop();terminal.value="";log("^C");return;}
    if(event.key!=="Enter")return;event.preventDefault();const value=terminal.value;terminal.value="";
    if(waitingForInput&&/^spk\s+(stop|finish)\s*$/i.test(value.trim())){stop();log("[Spark program stopped]");}
    else if(waitingForInput){log(value);const resolve=waitingForInput;waitingForInput=null;ps.textContent=">";ps.textContent=">";resolve(value!==""&&!Number.isNaN(Number(value))?Number(value):value);}
    else terminalCommand(value);
  });
  $("export").onclick=openExportModal;$("closeExport").onclick=closeExportModal;$("exportModal").addEventListener("click",event=>{if(event.target===$("exportModal"))closeExportModal();});document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!$("exportModal").hidden)closeExportModal();if(event.key==="Escape"&&!$("fileModal").hidden)closeFileModal();});$("exportHtml").onclick=()=>{closeExportModal();exportChoice("html");};$("exportCss").onclick=()=>{closeExportModal();exportChoice("css");};$("exportZip").onclick=()=>{closeExportModal();exportChoice("zip");};$("exportFolder").onclick=()=>{closeExportModal();exportChoice("folder");};$("save").onclick=saveFile;$("run").onclick=()=>run();$("stop").onclick=()=>{stop();log("[Stopped]");};
  
  const docs = [
    ['print', 'Shows words or a value in the terminal.', 'print "hello"\nprint 2 + 3'],
    ['ask', 'Asks a question and waits for an answer. Store the answer in a variable.', 'var name = ask "your name?"\nprint name'],
    ['ai', 'Sends a prompt to Spark AI and returns its response. Requires AI settings on the Spark server.', 'let answer = ai("Explain gravity simply")\nprint answer'],
    ['AI provider setup', 'Configure the Spark server with Groq or Gemini. In Render, open your Spark server service, choose Environment, and add the variables below. Save changes and wait for the service to redeploy. Never put API keys in Spark code, browser code, exported HTML, or GitHub.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b\nGROQ_API_KEY=your-private-key'],
    ['Find an AI model', 'For Groq, open Groq Console and go to Models or the model list. Choose a model that supports text generation or chat completions, then copy its exact model ID into AI_MODEL. Do not choose text-to-speech, transcription, or audio-only models for ai(). Example text model ID: openai/gpt-oss-120b. Model availability can change.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b'],
    ['Groq setup', 'Create a Groq API key in Groq Console. In the Spark server environment, set AI_PROVIDER to groq, AI_MODEL to a text-generation model ID, and GROQ_API_KEY to your private key. Keep the key secret. Example model ID shown below; check Groq Console to confirm it is currently available to your account.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b\nGROQ_API_KEY=your-private-key'],
    ['Gemini setup', 'Create a Gemini API key in Google AI Studio. In the Spark server environment, set AI_PROVIDER to gemini, AI_MODEL to a Gemini model ID available to your account, and GEMINI_API_KEY to your private key. Do not set the Groq provider at the same time.', 'AI_PROVIDER=gemini\nAI_MODEL=your-gemini-model-id\nGEMINI_API_KEY=your-private-key'],
    ["JavaScript project files","Add .js files for regular browser JavaScript and .mjs files for JavaScript modules. Spark renders the .spk page first, then runs project scripts in alphabetical folder-path order. JavaScript files are bundled into generated websites and their original files are preserved in ZIP and folder exports. .cjs files are preserved as source but are not run in a browser.","// main.js\nSpark.onReady(() => {\n  document.querySelector(\"h1\")?.addEventListener(\"click\", () => {\n    Spark.log(\"Heading clicked!\");\n  });\n});"],
    ['Where AI settings go', 'AI provider settings are server environment variables, not Spark language commands. In Render, open the Spark server service, go to Environment, add or update the variables, and save. The server restarts or redeploys to apply them. A developer running their own Spark server can set the same variables in their local server environment.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b\nGROQ_API_KEY=your-private-key'],
    ['AI key safety', 'Never share an API key, paste it into Spark code, commit it to GitHub, or include it in an exported website. Keep it in the server environment. The hosted Spark server uses the key configured by its operator; this setup does not give every Studio user a separate personal key.', 'GROQ_API_KEY=keep-this-private'],
    ['let / var', 'Creates a variable to save information. You can update it later.', 'let score = 0\nscore = score + 1\nprint score'],
    ['if / else', 'Runs different code depending on whether a condition is true.', 'if score is 1 {\n  print "one"\n} else if score is 2 {\n  print "two"\n} else {\n  print "other"\n}'],
    ['is / !is', 'Compares values. Spark also supports ==, !=, <, >, <=, and >=.', 'if name !is "sam" {\n  print "hi stranger"\n}'],
    ['and / or / not', 'Combines or reverses conditions. ! also means not.', 'if score > 1 and not (score > 5) {\n  print "ok"\n}'],
    ['repeat', 'Repeats a block a set number of times.', 'repeat 3 {\n  print "again"\n}'],
    ['while', 'Repeats a block while its condition stays true.', 'var n = 3\nwhile n > 0 {\n  print n\n  n = n - 1\n}'],
    ['func / return', 'Creates your own reusable command (function). return sends a value back.', 'func double(x) {\n  return x * 2\n}\nprint double(4)'],
    ['math', 'Use +, -, *, /, and % for addition, subtraction, multiplication, division, and remainder.', 'print (2 + 3) * 4 / 2 % 3'],
    ['# comment', 'A note for humans. Spark ignores comment lines.', '# this is my game'],
    ['window', 'Sets the title of the app-style preview window.', 'window "My App"'],
    ['page', 'Starts a webpage in the live preview. Put page content commands after it.', 'page "My Website";\ntitle "Welcome!";\nheading "Hello world!";\ntext "My first Spark webpage.";'],
    ['title', 'Sets the webpage or preview title.', 'title "My Website"'],
    ['image', 'Displays an image using its URL.', 'image "https://example.com/photo.png"'],
    ['link', 'Creates a clickable link.', 'link "Visit Google" "https://google.com"'],
    ['input', 'Adds a text input field to the webpage.', 'input "Enter your name"'],
    ['container', 'Groups webpage elements inside a bordered box.', 'container {\n  heading "Inside a box"\n  text "Grouped content"\n}'],
    ['style', 'Changes the last created element using a CSS property and value.', 'button "Blue button" { print "Blue" }\nstyle "background" "blue"'],
    ['on click', 'Runs Spark code when the last created element is clicked.', 'button "Click me" { }\non click {\n  print "You clicked it!"\n}'],
    ['background', 'Changes the preview or webpage background color.', 'background "black"'],
    ['color', 'Changes the text color of the last element.', 'heading "Hi"\ncolor "purple"'],
    ['size', 'Sets the text size of the last element.', 'text "Big"\nsize 30'],
    ['font', 'Changes the font of the last element.', 'text "Fancy"\nfont "Georgia"'],
    ['align', 'Moves the last element: left, center or right.', 'button "Go" { print "go" }\nalign "center"'],
    ['round', 'Rounds the corners of the last element.', 'button "Soft" { print "hi" }\nround 20'],
    ['heading', 'Adds a large heading to the webpage.', 'heading "Welcome"'],
    ['text', 'Adds a normal paragraph of text.', 'text "press the button"'],
    ['button', 'Creates a button that runs its block when clicked.', 'button "click me" {\n  print "clicked"\n}']
  ];
  docs.push(
    [    "icon", "Displays a built-in text icon by name. Supported names include send, search, home, heart, star, check, plus, close, settings, user, menu, and arrow.", "icon \"send\""],
    [    "modal", "Creates a popup dialog. A close button is added automatically.", "modal \"Settings\" {\n  text \"Change your preferences here.\"\n}"],
    [    "tabs / tab", "Creates tab navigation. Put each tab's content inside its own block.", "tabs {\n  tab \"Home\" {\n    text \"Welcome home.\"\n  }\n  tab \"Settings\" {\n    text \"Your settings.\"\n  }\n}"],
    [    "dropdown / option", "Creates a dropdown using the options declared in its block. Add as to name it for on input.", "dropdown \"Choose a fruit\" as \"fruit\" {\n  option \"Apple\"\n  option \"Orange\"\n}"],
    [    "checkbox", "Adds a checkbox. Use as to give it a name that on input can listen to.", "checkbox \"Remember me\" as \"remember\""],
    [    "radio", "Adds a radio control. Use as to give it a name that on input can listen to.", "radio \"Use compact layout\" as \"compact\""],
    [    "component", "Defines a reusable group of elements. Use component with the same name later to display it.", "component \"Card\" {\n  heading \"A reusable card\"\n  text \"Card content\"\n}\ncomponent \"Card\""],
    [    "state / set", "Creates a state variable and updates it. Text elements that display the state variable update when it changes.", "state count = 0\ntext count\nset count = count + 1"],
    [    "for / in", "Runs a block once for each item in an array, string, or object.", "array names = [\"Ada\", \"Sam\", \"Kai\"]\nfor name in names {\n  text name\n}"],
    [    "delay", "Waits for the requested number of milliseconds, then runs the block. Maximum delay is five minutes.", "delay 1000 {\n  print \"One second passed\"\n}"],
    [    "on input", "Runs a block when a named input or dropdown changes. The element's name is available as a variable.", "input \"Your name\" as \"username\"\non input \"username\" {\n  print username\n}"],
    [    "on key", "Runs a block when the matching key is pressed in the webpage.", "on key \"Enter\" {\n  print \"Enter was pressed\"\n}"],
    [    "show / hide / toggle", "Shows, hides, or toggles an element by its ID or CSS selector.", "hide \"#details\"\nshow \"#details\"\ntoggle \"#details\""],
    [    "array", "Creates an array variable. Array literals use square brackets and comma-separated values.", "array scores = [10, 20, 30]\nprint scores[0]"],
    [    "push", "Adds a value to the end of an array.", "push scores 40"],
    [    "remove", "Removes an array item by its zero-based index.", "remove scores 0"],
    [    "object", "Creates an object with named properties. Read properties with dot notation.", "object user {\n  name: \"Ada\",\n  role: \"Developer\"\n}\nprint user.name"],
    [    "json.parse / json.stringify", "Converts JSON text into Spark data, or converts Spark data into JSON text.", "let data = json.parse(\"{\\\"ready\\\":true}\")\nlet saved = json.stringify(data)"],
    [    "storage.set / storage.get / storage.remove", "Saves structured values in browser local storage, reads them later, or removes a saved key.", "storage.set \"theme\" \"dark\"\nlet theme = storage.get(\"theme\")\nstorage.remove \"theme\""],
    [    "session.set / session.get / session.remove", "Uses session storage, which is cleared when the browser session ends.", "session.set \"draft\" \"hello\"\nlet draft = session.get(\"draft\")"],
    [    "file.read", "Opens a file picker and returns the selected file's text. Returns null if no file is selected.", "let contents = await file.read()"],
    [    "file.write", "Downloads a text file with the supplied name and contents.", "file.write \"notes.txt\" \"Hello from Spark!\""],
    [    "clipboard.copy", "Copies text to the clipboard. Browser permission and a secure context may be required.", "clipboard.copy \"Copied from Spark\""],
    [    "fetch", "Makes an HTTP request and returns parsed JSON when possible, otherwise text. CORS rules still apply.", "let result = await fetch(\"https://example.com/data\")"],
    [    "get", "Sends an HTTP GET request and returns parsed JSON when possible, otherwise text.", "let profile = await get(\"/api/me\")"],
    [    "post", "Sends JSON using an HTTP POST request and returns parsed JSON when possible, otherwise text.", "let result = await post(\"/api/example\", {name: \"Ada\"})"],
    [    "header", "Adds a default header to later Spark HTTP requests.", "header \"Authorization\" \"Bearer YOUR_TOKEN\"\nlet data = await get(\"/api/private\")"],
    [    "await", "Waits for an asynchronous operation, such as an HTTP request or file read, before continuing.", "let result = await get(\"/api/data\")\nprint result"],
    [    "try / catch", "Handles errors without stopping the rest of the program. The catch variable contains the error message.", "try {\n  let data = await get(\"/api/data\")\n} catch error {\n  print error\n}"],
    [    "websocket.connect", "Opens a WebSocket connection. The returned socket supports browser WebSocket properties and methods such as send() and close().", "let socket = websocket.connect(\"wss://example.com/socket\")\nsocket.send(\"hello\")"],
    [    "url.get", "Reads a query parameter from the current page URL.", "let invite = url.get(\"invite\")"],
    [    "auth.login", "Signs in with the Spark server account API. Provide an email and password; the server sets a secure session cookie.", "let result = await auth.login(\"you@example.com\", \"your-password\")"],
    [    "auth.signup", "Creates an account through the Spark server account API.", "let result = await auth.signup(\"username\", \"you@example.com\", \"your-password\")"],
    [    "auth.logout / auth.me", "Signs out of the current Spark session, or retrieves the signed-in user.", "let current = await auth.me()\nlet result = await auth.logout()"],
    [    "import", "Loads another .spk file from the project and runs it in the same program scope. Imported files are included in project preview and exports.", "import \"helpers.spk\""],
    ["alert","Shows a browser alert message. Usually place it inside a button block or an on click handler so it appears after a user action.","button \"Show message\" {\n  alert(\"Hello from Spark!\")\n}"],
    ["confirm","Shows a yes-or-no confirmation dialog and returns true when the visitor confirms. Use the result in an if statement.","button \"Continue\" {\n  if confirm(\"Continue?\") {\n    print \"Continuing\"\n  } else {\n    print \"Cancelled\"\n  }\n}"],
    ["focus","Moves keyboard focus to an element by its ID or CSS selector. Name inputs with as so Spark can find them.","input \"Your name\" as \"username\"\nbutton \"Focus name\" {\n  focus(\"username\")\n}"],
    ["enable","Enables a form control by its ID or CSS selector. Works with named inputs, checkboxes, radios, and dropdowns.","input \"Your name\" as \"username\"\nbutton \"Enable name field\" {\n  enable(\"username\")\n}"],
    ["disable","Disables a form control by its ID or CSS selector. Works with named inputs, checkboxes, radios, and dropdowns.","input \"Your name\" as \"username\"\nbutton \"Disable name field\" {\n  disable(\"username\")\n}"],
    ["navigate","Navigates the current page to a URL or a page path. Use it inside a button or on click handler for user-triggered navigation.","button \"Open About\" {\n  navigate(\"/about\")\n}"],
    ["reload","Reloads the current page. Usually call it from a button block or on click handler.","button \"Reload page\" {\n  reload()\n}"],
    ["back","Goes to the previous page in the browser history.","button \"Go back\" {\n  back()\n}"],
    ["forward","Goes to the next page in the browser history, when one is available.","button \"Go forward\" {\n  forward()\n}"],
    ["length","Returns the number of characters in a string or the number of items in an array.","let word = \"Spark\"\nprint length(word)"],
    ["split","Splits text into an array wherever the separator appears.","let colors = split(\"red,green,blue\", \",\")\nprint colors[0]"],
    ["math.round","Rounds a number to the nearest whole number.","print math.round(4.6)"],
    ["math.floor","Rounds a number down to the nearest whole number.","print math.floor(4.9)"],
    ["math.random","Returns a random whole number from the inclusive range. Use a hyphen between the limits, such as math.random(1-10).","print math.random(1-10)"]
  );
  const spcDocs = [
    ["SPC overview","SPC files customize presentation. Keep logic in .spk and appearance in .spc.","theme \"dark\"\nbackground \"#171421\"\ncolor \"#ffffff\"\nfont \"Nunito\""],
    ["background / background-image / color","Set backgrounds, URL-backed images, and text colors. Colors must be hexadecimal.","background \"#171421\"\nbackground-image \"https://example.com/wallpaper.png\"\ncolor \"#ffffff\""],
    ["theme / opacity","Choose a light or dark base theme and set transparency.","theme \"dark\"\nopacity 0.9"],
    ["border / border-color / border-width / radius / shadow / blur","Control borders, corner rounding, shadows, and blur.","border 1\nborder-color \"#c4a1ff\"\nradius 12\nshadow \"soft\""],
    ["visibility / display / overflow","Control visibility, display mode, and overflow behavior.","visibility \"visible\"\ndisplay \"flex\"\noverflow \"auto\""],
    ["font / font-size / font-weight / font-style","Control font family, size, weight, and style.","font \"Nunito\"\nfont-size 18\nfont-weight \"bold\""],
    ["text-align / text-decoration / text-transform / letter-spacing / line-height / text-shadow / word-spacing / text-overflow / text-wrap","Control text layout and appearance.","text-align \"center\"\ntext-transform \"uppercase\"\nline-height 1.5"],
    ["position / top / bottom / left / right / width / height / min-width / max-width / min-height / max-height","Control positioning and dimensions.","position \"relative\"\nwidth 100%\nmax-width 900"],
    ["margin / padding / align / justify / direction / gap / z-index","Control spacing, alignment, layout direction, and layers.","direction \"row\"\nalign \"center\"\njustify \"space-between\"\ngap 12"],
    ["button-style / input-style / container-style / card-style / panel-style / menu-style / dropdown-style","Apply named presets to common UI components.","selector \"button\" { button-style \"primary\" }"],
    ["checkbox-style / slider-style / tooltip-style / modal-style / scrollbar-style / icon-style / image-style","Customize common controls and visual components.","selector \"img\" { image-style \"rounded\" }"],
    ["hover / active / focus / disabled / selected / checked","Set interactive state styles inside a selector block.","selector \"button\" { hover { background \"#d7b8ff\" } }"],
    ["transition / transition-speed / cursor / transform / rotate / scale","Control interaction transitions and transformations.","selector \"button\" { transition \"all .2s ease\"\nscale 1.03\ncursor \"pointer\" }"],
    ["animation / animation-speed / animation-delay / fade-in / fade-out / slide-in / slide-out / bounce / pulse / shake / spin / glow","Add motion and visual effects.","selector \"heading\" { fade-in\nanimation-speed \".6s\" }"],
    ["outline / filter / brightness / saturation / contrast / grayscale","Control outlines and image or element filters.","selector \"img\" { grayscale 0 }"],
    ["screen / mobile / tablet / desktop / orientation / breakpoint / hide-on / show-on / responsive-width / responsive-height","Create responsive presentation rules.","mobile { width 100% }\ndesktop { max-width 1100 }"],
    ["window-background / window-border / window-radius / window-shadow / window-size / window-position / titlebar / sidebar / toolbar / navigation","Customize app-like window regions and layout.","window-background \"#171421\"\nwindow-radius 16"],
    ["terminal-background / terminal-color / terminal-font / terminal-size / terminal-cursor / terminal-prompt / terminal-selection / terminal-scrollbar / terminal-error-color / terminal-success-color","Customize terminal appearance and status colors.","terminal-background \"#100e1c\"\nterminal-color \"#ffffff\"\nterminal-success-color \"#b8e6c1\""],
    ["selector","Select an element or component for styling.","selector \"button\" { background \"#c4a1ff\" }"],
    ["class / apply / inherit","Define and reuse named style groups or inherit component styling.","class \"primary\" { color \"#ffffff\" }\napply \"primary\""],
    ["reset / default / variable / import / override / important / platform / accessibility","Reset styles, define reusable values, import SPC files, and set platform/accessibility options.","variable \"accent\" \"#c4a1ff\"\nimport \"./shared.spc\""]
  ];
  let helpMode="spk";
  const docKinds = Object.fromEntries([
    ["output",["print","ask","ai"]],
    ["vars",["let / var","state / set","array","push","remove","object","json.parse / json.stringify","storage.set / storage.get / storage.remove","session.set / session.get / session.remove","file.read","file.write","clipboard.copy","length","split"]],
    ["flow",["if / else","is / !is","and / or / not","repeat","while","for / in","try / catch","# comment"]],
    ["func",["func / return","function","math","math.round","math.floor","math.random","fetch","get","post","header","await","websocket.connect","url.get","auth.login","auth.signup","auth.logout / auth.me","import","AI provider setup","Find an AI model","Groq setup","Gemini setup","Where AI settings go","AI key safety","JavaScript project files"]],
    ["elements",["window","page","title","heading","text","image","link","input","container","button","icon","modal","tabs / tab","dropdown / option","checkbox","radio","component","alert","confirm","focus","enable","disable"]],
    ["behavior",["on click","on input","on key","delay","show / hide / toggle","navigate","reload","back","forward"]],
    ["styling",["background","style","color","size","font","align","round"]]
  ].flatMap(([kind,names])=>names.map(name=>[name,kind])));

  function highlightSPKExample(source){
    try{
    const tokens=SparkCore.lex(source);
    let html="",cursor=0;
    const appendGap=gap=>{
      let start=0;
      while(start<gap.length){
        const hash=gap.indexOf("#",start);
        if(hash<0){html+=escapeHTML(gap.slice(start));break;}
        html+=escapeHTML(gap.slice(start,hash));
        const lineEnd=gap.indexOf("\n",hash);
        const stop=lineEnd<0?gap.length:lineEnd;
        html+='<span class="com">'+escapeHTML(gap.slice(hash,stop))+'</span>';
        if(lineEnd<0)break;
        html+="\n";start=lineEnd+1;
      }
    };
    for(const token of tokens){
      if(token.type==="end")break;
      appendGap(source.slice(cursor,token.at));
      let end=token.at+String(token.value).length;
      if(token.type==="str"){
        end=token.at+1;
        while(end<source.length){
          if(source.charCodeAt(end)===92){end+=2;continue;}
          if(source[end]==='"'){end++;break;}
          end++;
        }
      }
      const raw=source.slice(token.at,end);
      const kind=token.type==="str"?"str":token.type==="num"?"num":token.type==="name"?keywords[token.value]:token.type==="sym"?"op":"";
      html+=kind?'<span class="'+kind+'">'+escapeHTML(raw)+'</span>':escapeHTML(raw);
      cursor=end;
    }
    appendGap(source.slice(cursor));
    return html;
    }catch(error){
      // Some Help examples are configuration or JavaScript snippets, not SPK.
      // A failed tokenization must never prevent the Help list from rendering.
      return escapeHTML(source);
    }
  }
  function highlightSPCExample(source){
    try{
      const tokens=SparkSPC.lex(source);
      let html="",lineHasWord=false;
      for(let i=0;i<tokens.length-1;i++){
        const token=tokens[i],next=tokens[i+1],raw=source.slice(token.at,next.at);
        if(token.type==="space"){html+=escapeHTML(raw);if(raw.includes("\n"))lineHasWord=false;continue;}
        let cls="";
        if(token.type==="word"){cls=lineHasWord?"spc-value":"spc-command";lineHasWord=true;}
        else if(token.type==="string")cls="spc-value";
        else if(token.type==="color")cls="spc-color";
        else if(token.type==="number")cls="spc-number";
        else if(token.type==="comment")cls="spc-comment";
        else if(token.type==="punct")cls="spc-punct";
        if(token.type==="comment"&&raw.includes("\n"))lineHasWord=false;
        if(token.type==="punct"&&(token.value==="{"||token.value===";"))lineHasWord=false;
        html+=cls?'<span class="'+cls+'">'+escapeHTML(raw)+'</span>':escapeHTML(raw);
      }
      return html;
    }catch(error){return escapeHTML(source);}
  }
  function showDocs(){
    const wanted=$("search").value.trim().toLowerCase(),activeDocs=helpMode==="spc"?spcDocs:docs;
    const found=activeDocs.filter(d=>d.join(" ").toLowerCase().includes(wanted));
    $("list").innerHTML=found.map(([name,about,example])=>'<article class="doc-result"><h3 class="'+(helpMode==="spc"?"spc-command":(docKinds[name]||""))+'">Command: '+escapeHTML(name)+'</h3><p><strong>What it does:</strong> '+escapeHTML(about)+'</p><p><strong>Example:</strong></p><pre>'+(helpMode==="spc"?highlightSPCExample(example):highlightSPKExample(example))+'</pre></article>').join("")||'<p class="empty">No matches in '+helpMode.toUpperCase()+' help.</p>';
  }
  function setHelpMode(mode){helpMode=mode;const spk=mode==="spk";$("helpSpk").classList.toggle("!bg-[#29233f]",spk);$("helpSpc").classList.toggle("!bg-[#29233f]",!spk);$("search").placeholder=spk?"Search SPK commands…":"Search SPC commands…";$("legend").innerHTML=spk?"<span><b class=vars>Blue</b> variables and data</span><span><b class=output>Yellow</b> output</span><span><b class=flow>Purple</b> logic</span><span><b class=func>Orange</b> functions and imports</span><span><b class=elements>Green</b> elements and UI</span><span><b class=behavior>Pink</b> events and navigation</span><span><b class=styling>Cyan</b> styling</span>":"<span style='color:#c4a1ff'>Pastel purple: commands</span><span style='color:#a8d8ff'>Pastel blue: values</span><span style='color:#f6a6c1'>Pastel pink: hex colors</span><span style='color:#b8e6c1'>Pastel green: numbers</span>";showDocs();}
  function openHelp(){ $("help").hidden=false;$("search").value="";setHelpMode(helpMode);$("search").focus(); }
  $("helpBtn").onclick=openHelp;$("docsShortcut").onclick=openHelp;$("closeHelp").onclick=()=>$("help").hidden=true;$("helpSpk").onclick=()=>setHelpMode("spk");$("helpSpc").onclick=()=>setHelpMode("spc");$("search").addEventListener("input",showDocs);$("help").addEventListener("click",e=>{if(e.target===$("help"))$("help").hidden=true;});
  code.addEventListener("input",()=>{if(!currentSupported)return;dirty=true;syncActiveFile();updateName();paint();});
  code.addEventListener("keydown",event=>{
    if(event.key==="Tab"||event.key==="Enter"){event.preventDefault();insertTextAtCaret(event.key==="Tab"?"  ":"\n");}
  });
  code.addEventListener("paste",event=>{
    event.preventDefault();insertTextAtCaret(event.clipboardData.getData("text/plain"));
  });
  document.addEventListener("keydown",event=>{
    const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
    if(saveChordPending){
      if(key==="s"&&!modifier){event.preventDefault();clearTimeout(saveChordTimer);saveChordTimer=null;saveChordPending=false;saveFile();return;}
      if(key!=="control"&&key!=="meta"&&key!=="shift"){clearTimeout(saveChordTimer);saveChordTimer=null;saveChordPending=false;}
    }
    if(modifier&&key==="k"){event.preventDefault();saveChordPending=true;clearTimeout(saveChordTimer);saveChordTimer=setTimeout(()=>{saveChordPending=false;saveChordTimer=null;},1500);log("[Save shortcut: press S to save the project.]");return;}
    if(modifier&&key==="s"){event.preventDefault();saveFile();return;}
    if(modifier&&key==="o"){event.preventDefault();openFile();return;}
    if(modifier&&key==="f"){event.preventDefault();openHelp();return;}
    if(event.key==="F5"){event.preventDefault();run();}
    if(event.key==="Escape")$("help").hidden=true;
  });
  syncActiveFile();renderProjectFiles();paint();updateName();ps.textContent=">";clearPreview();
})();
