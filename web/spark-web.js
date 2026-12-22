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
    const parts=source.split(/(#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b|==|!=|<=|>=|[{}()[\],;=+*/%<>!-])/g);
    code.innerHTML=parts.map(part=>{
      const kind=part.startsWith("#")?"com":part.startsWith('"')||part.startsWith("'")?"str":/^\d+(?:\.\d+)?$/.test(part)?"num":keywords[part]||(/^(==|!=|<=|>=|[{}()[\],;=+*/%<>!-])$/.test(part)?"op":"");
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
    const name=file.name||"untitled",ext=name.includes(".")?name.split(".").pop().toLowerCase():"";
    currentName=name;currentKind=ext;currentSupported=ext==="spk"||ext==="spc";dirty=false;stop();$("openFile").value="";$("openFolderInput").value="";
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
      item.textContent=(file.name.toLowerCase().endsWith(".spc")?"🎨 ":"⚡ ")+(file.webkitRelativePath?file.webkitRelativePath.split("/").slice(1).join("/"):file.name);
      item.onclick=()=>loadProjectFile(file);host.append(item);
    });
  }
  $("openFolder").onclick=()=>{if(dirty&&!confirm("Discard unsaved changes?"))return;$("openFolderInput").click();};
  $("openFolderInput").addEventListener("change",event=>{
    projectFiles=Array.from(event.target.files||[]).filter(file=>/\.(spk|spc)$/i.test(file.name));
    renderProjectFiles();event.target.value="";
    if(projectFiles.length){hist.textContent="[Opened project folder with "+projectFiles.length+" Spark files]\\n";const main=projectFiles.find(file=>file.name.toLowerCase()==="main.spk")||projectFiles.find(file=>file.name.toLowerCase().endsWith(".spk"))||projectFiles[0];loadProjectFile(main);}
    else log("[No .spk or .spc files found in that folder.]");
  });

  const EMBEDDED_SPARK_CORE="Ly8gQnJvd3Nlci1mcmllbmRseSBTcGFyayBpbnRlcnByZXRlci4gQXN5bmMgZXhlY3V0aW9uIGFsbG93cyB0ZXJtaW5hbC1iYXNlZCBhc2sgcHJvbXB0cy4KKGZ1bmN0aW9uIChnbG9iYWwpIHsKICBmdW5jdGlvbiBsZXgoc3JjKSB7CiAgICBjb25zdCByZSA9IC9ccyt8Iy4qfChcZCsoPzpcLlxkKyk/KXwiKFteIlxuXSopInwoW0EtWmEtel9dXHcqKXwoPT18IT18PD18Pj18Wy0rKlwvJTw+PSgpe30sOyFdKXwoLikvZzsKICAgIGNvbnN0IHRva2Vucz1bXTtsZXQgbSxsaW5lPTE7CiAgICB3aGlsZSgobT1yZS5leGVjKHNyYykpKXtjb25zdFtyYXcsbnVtLHN0cixuYW1lLHN5bSxiYWRdPW07CiAgICAgIGlmKG51bSl0b2tlbnMucHVzaCh7dHlwZToibnVtIix2YWx1ZTpOdW1iZXIobnVtKSxsaW5lLGF0Om0uaW5kZXh9KTsKICAgICAgZWxzZSBpZihzdHIhPT11bmRlZmluZWQpdG9rZW5zLnB1c2goe3R5cGU6InN0ciIsdmFsdWU6c3RyLGxpbmUsYXQ6bS5pbmRleH0pOwogICAgICBlbHNlIGlmKG5hbWUpdG9rZW5zLnB1c2goe3R5cGU6Im5hbWUiLHZhbHVlOm5hbWUsbGluZSxhdDptLmluZGV4fSk7CiAgICAgIGVsc2UgaWYoc3ltKXRva2Vucy5wdXNoKHt0eXBlOiJzeW0iLHZhbHVlOnN5bSxsaW5lLGF0Om0uaW5kZXh9KTsKICAgICAgZWxzZSBpZihiYWQpdGhyb3cgT2JqZWN0LmFzc2lnbihuZXcgRXJyb3IoYmFkPT09JyInP2BMaW5lICR7bGluZX06IG1pc3NpbmcgdGhlIGNsb3NpbmcgImA6YExpbmUgJHtsaW5lfTogIiR7YmFkfSIgaXNuJ3QgYWxsb3dlZCBoZXJlYCkse2F0Om0uaW5kZXh9KTsKICAgICAgbGluZSs9cmF3LnNwbGl0KCJcbiIpLmxlbmd0aC0xOwogICAgfQogICAgdG9rZW5zLnB1c2goe3R5cGU6ImVuZCIsdmFsdWU6ImVuZCBvZiBmaWxlIixsaW5lLGF0OnNyYy5sZW5ndGh9KTtyZXR1cm4gdG9rZW5zOwogIH0KICBmdW5jdGlvbiBwYXJzZSh0b2tlbnMpewogICAgbGV0IHBvcz0wO2NvbnN0IHBlZWs9KCk9PnRva2Vuc1twb3NdLG5leHQ9KCk9PnRva2Vuc1twb3MrK10saXM9dj0+cGVlaygpLnR5cGUhPT0ic3RyIiYmcGVlaygpLnZhbHVlPT09djsKICAgIGNvbnN0IGZhaWw9d2hhdD0+e2NvbnN0IGJlZm9yZT10b2tlbnNbcG9zLTFdLHQ9cGVlaygpLGJhZD0hYmVmb3JlfHx0LmxpbmU9PT1iZWZvcmUubGluZT90OmJlZm9yZTt0aHJvdyBPYmplY3QuYXNzaWduKG5ldyBFcnJvcihgTGluZSAke2JhZC5saW5lfTogZXhwZWN0ZWQgJHt3aGF0fSBoZXJlYCkse2F0OmJhZC5hdH0pO307CiAgICBjb25zdCBlYXQ9dj0+aXModik/bmV4dCgpOmZhaWwoImEgIit2KSxpZGVudD0oKT0+cGVlaygpLnR5cGU9PT0ibmFtZSI/bmV4dCgpLnZhbHVlOmZhaWwoImEgbmFtZSBvciB2YWx1ZSIpOwogICAgZnVuY3Rpb24gYmxvY2soKXtlYXQoInsiKTtjb25zdCBib2R5PVtdO3doaWxlKCFpcygifSIpKXtpZihwZWVrKCkudHlwZT09PSJlbmQiKWZhaWwoImEgfSIpO2JvZHkucHVzaChzdGF0ZW1lbnQoKSk7fWVhdCgifSIpO3JldHVybiBib2R5O30KICAgIGZ1bmN0aW9uIGxpc3QoaXRlbSl7ZWF0KCIoIik7Y29uc3Qgb3V0PVtdO3doaWxlKCFpcygiKSIpKXtvdXQucHVzaChpdGVtKCkpO2lmKCFpcygiKSIpKWVhdCgiLCIpO31lYXQoIikiKTtyZXR1cm4gb3V0O30KICAgIGZ1bmN0aW9uIHN0YXRlbWVudCgpe2NvbnN0IG49Y29tbWFuZCgpO2lmKCFbImlmIiwid2hpbGUiLCJyZXBlYXQiLCJmdW5jIiwiYnV0dG9uIiwiY29udGFpbmVyIiwib25DbGljayJdLmluY2x1ZGVzKG4udHlwZSkpe2lmKGlzKCI7IikpbmV4dCgpO2Vsc2UgaWYocGVlaygpLnR5cGUhPT0iZW5kIiYmIWlzKCJ9IikmJnBlZWsoKS5saW5lPT09dG9rZW5zW3Bvcy0xXS5saW5lKWZhaWwoImEgOyBvciBhIG5ldyBsaW5lIik7fXJldHVybiBuO30KICAgIGZ1bmN0aW9uIGNvbW1hbmQoKXsKICAgICAgaWYoaXMoImxldCIpfHxpcygidmFyIikpe25leHQoKTtjb25zdCBuYW1lPWlkZW50KCk7ZWF0KCI9Iik7cmV0dXJue3R5cGU6ImxldCIsbmFtZSx2YWx1ZTpleHByKCl9O30KICAgICAgaWYoaXMoInByaW50Iikpe25leHQoKTtyZXR1cm57dHlwZToicHJpbnQiLHZhbHVlOmV4cHIoKX07fQogICAgICBpZihpcygicmV0dXJuIikpe25leHQoKTtyZXR1cm57dHlwZToicmV0dXJuIix2YWx1ZTpleHByKCl9O30KICAgICAgaWYoWyJ3aW5kb3ciLCJoZWFkaW5nIiwidGV4dCIsImJhY2tncm91bmQiLCJ0aXRsZSIsImltYWdlIiwiaW5wdXQiXS5pbmNsdWRlcyhwZWVrKCkudmFsdWUpJiZwZWVrKCkudHlwZT09PSJuYW1lIilyZXR1cm57dHlwZToic2NyZWVuIix3aGF0Om5leHQoKS52YWx1ZSx2YWx1ZTpleHByKCl9OwogICAgICBpZihpcygibGluayIpKXtuZXh0KCk7cmV0dXJue3R5cGU6ImxpbmsiLGxhYmVsOmV4cHIoKSx1cmw6ZXhwcigpfTt9CiAgICAgIGlmKGlzKCJzdHlsZSIpKXtuZXh0KCk7cmV0dXJue3R5cGU6InN0eWxlIixwcm9wZXJ0eTpleHByKCksdmFsdWU6ZXhwcigpfTt9CiAgICAgIGNvbnN0IGxvb2s9e2NvbG9yOiJjb2xvciIsc2l6ZToiZm9udC1zaXplIixmb250OiJmb250LWZhbWlseSIsYWxpZ246InRleHQtYWxpZ24iLHJvdW5kOiJib3JkZXItcmFkaXVzIn07CiAgICAgIGlmKHBlZWsoKS50eXBlPT09Im5hbWUiJiZPYmplY3QuaGFzT3duKGxvb2sscGVlaygpLnZhbHVlKSYmIVsiPSIsIigiXS5pbmNsdWRlcyh0b2tlbnNbcG9zKzFdLnZhbHVlKSl7Y29uc3Qgd29yZD1uZXh0KCkudmFsdWU7bGV0IHZhbHVlPWV4cHIoKTtpZih3b3JkPT09InNpemUifHx3b3JkPT09InJvdW5kIil2YWx1ZT17dHlwZToib3AiLG9wOiIrIixsZWZ0OnZhbHVlLHJpZ2h0Ont0eXBlOiJ2YWx1ZSIsdmFsdWU6InB4In19O3JldHVybnt0eXBlOiJzdHlsZSIscHJvcGVydHk6e3R5cGU6InZhbHVlIix2YWx1ZTpsb29rW3dvcmRdfSx2YWx1ZX07fQogICAgICBpZihpcygicGFnZSIpKXtuZXh0KCk7cmV0dXJue3R5cGU6InBhZ2UiLG5hbWU6ZXhwcigpfTt9CiAgICAgIGlmKGlzKCJjb250YWluZXIiKSl7bmV4dCgpO3JldHVybnt0eXBlOiJjb250YWluZXIiLGJvZHk6YmxvY2soKX07fQogICAgICBpZihpcygib24iKSl7bmV4dCgpO2VhdCgiY2xpY2siKTtyZXR1cm57dHlwZToib25DbGljayIsYm9keTpibG9jaygpfTt9CiAgICAgIGlmKGlzKCJidXR0b24iKSl7bmV4dCgpO3JldHVybnt0eXBlOiJidXR0b24iLGxhYmVsOmV4cHIoKSxib2R5OmJsb2NrKCl9O30KICAgICAgaWYoaXMoInJlcGVhdCIpKXtuZXh0KCk7cmV0dXJue3R5cGU6InJlcGVhdCIsdGltZXM6ZXhwcigpLGJvZHk6YmxvY2soKX07fQogICAgICBpZihpcygid2hpbGUiKSl7bmV4dCgpO3JldHVybnt0eXBlOiJ3aGlsZSIsdGVzdDpleHByKCksYm9keTpibG9jaygpfTt9CiAgICAgIGlmKGlzKCJpZiIpKXtuZXh0KCk7Y29uc3Qgbj17dHlwZToiaWYiLHRlc3Q6ZXhwcigpLGJvZHk6YmxvY2soKSxvdGhlcjpbXX07aWYoaXMoImVsc2UiKSl7bmV4dCgpO24ub3RoZXI9aXMoImlmIik/W3N0YXRlbWVudCgpXTpibG9jaygpO31yZXR1cm4gbjt9CiAgICAgIGlmKGlzKCJmdW5jIikpe25leHQoKTtyZXR1cm57dHlwZToiZnVuYyIsbmFtZTppZGVudCgpLHBhcmFtczpsaXN0KGlkZW50KSxib2R5OmJsb2NrKCl9O30KICAgICAgY29uc3QgZT1leHByKCk7aWYoaXMoIj0iKSl7aWYoZS50eXBlIT09InZhciIpZmFpbCgiYSB2YXJpYWJsZSBuYW1lIGJlZm9yZSB0aGUgPSIpO25leHQoKTtyZXR1cm57dHlwZToiYXNzaWduIixuYW1lOmUubmFtZSx2YWx1ZTpleHByKCl9O31yZXR1cm4gZTsKICAgIH0KICAgIGZ1bmN0aW9uIG9wZXJhdG9yKGxldmVsKXtpZihsZXZlbD09PTImJihpcygiaXMiKXx8KGlzKCIhIikmJnRva2Vuc1twb3MrMV0udmFsdWU9PT0iaXMiKSkpe2NvbnN0IGZsaXBwZWQ9bmV4dCgpLnZhbHVlPT09IiEiO2lmKGZsaXBwZWQpbmV4dCgpO2Vsc2UgaWYoaXMoIm5vdCIpfHxpcygiISIpKXtuZXh0KCk7cmV0dXJuIiE9Ijt9cmV0dXJuIGZsaXBwZWQ/IiE9IjoiPT0iO31yZXR1cm4gcGVlaygpLnR5cGUhPT0ic3RyIiYmbGV2ZWxzW2xldmVsXS5pbmNsdWRlcyhwZWVrKCkudmFsdWUpP25leHQoKS52YWx1ZTpudWxsO30KICAgIGNvbnN0IGxldmVscz1bWyJvciJdLFsiYW5kIl0sWyI9PSIsIiE9Il0sWyI8IiwiPiIsIjw9IiwiPj0iXSxbIisiLCItIl0sWyIqIiwiLyIsIiUiXV07CiAgICBmdW5jdGlvbiBleHByKGxldmVsPTApe2lmKGxldmVsPT09MiYmKGlzKCJub3QiKXx8aXMoIiEiKSkpe25leHQoKTtyZXR1cm57dHlwZToibm90Iix2YWx1ZTpleHByKDIpfTt9aWYobGV2ZWw9PT1sZXZlbHMubGVuZ3RoKXJldHVybiB1bmFyeSgpO2xldCBsZWZ0PWV4cHIobGV2ZWwrMSksb3A7d2hpbGUoKG9wPW9wZXJhdG9yKGxldmVsKSkpbGVmdD17dHlwZToib3AiLG9wLGxlZnQscmlnaHQ6ZXhwcihsZXZlbCsxKX07cmV0dXJuIGxlZnQ7fQogICAgZnVuY3Rpb24gdW5hcnkoKXtpZihpcygiLSIpKXtuZXh0KCk7cmV0dXJue3R5cGU6Im9wIixvcDoiLSIsbGVmdDp7dHlwZToidmFsdWUiLHZhbHVlOjB9LHJpZ2h0OnVuYXJ5KCl9O31jb25zdCB0PXBlZWsoKTtpZihpcygiYXNrIikpe25leHQoKTtyZXR1cm57dHlwZToiYXNrIixwcm9tcHQ6ZXhwcigpfTt9aWYodC50eXBlPT09Im51bSJ8fHQudHlwZT09PSJzdHIiKXtuZXh0KCk7cmV0dXJue3R5cGU6InZhbHVlIix2YWx1ZTp0LnZhbHVlfTt9aWYoaXMoIigiKSl7bmV4dCgpO2NvbnN0IGU9ZXhwcigpO2VhdCgiKSIpO3JldHVybiBlO31jb25zdCBuYW1lPWlkZW50KCk7cmV0dXJuIGlzKCIoIik/e3R5cGU6ImNhbGwiLG5hbWUsYXJnczpsaXN0KGV4cHIpfTp7dHlwZToidmFyIixuYW1lfTt9CiAgICBjb25zdCBwcm9ncmFtPVtdO3doaWxlKHBlZWsoKS50eXBlIT09ImVuZCIpcHJvZ3JhbS5wdXNoKHN0YXRlbWVudCgpKTtyZXR1cm4gcHJvZ3JhbTsKICB9CiAgY29uc3Qgc2FtZT0oYSxiKT0+dHlwZW9mIGE9PT0ic3RyaW5nIiYmdHlwZW9mIGI9PT0ic3RyaW5nIj9hLnRvTG93ZXJDYXNlKCk9PT1iLnRvTG93ZXJDYXNlKCk6YT09PWI7CiAgY29uc3Qgb3BzPXsiKyI6KGEsYik9PmErYiwiLSI6KGEsYik9PmEtYiwiKiI6KGEsYik9PmEqYiwiLyI6KGEsYik9PmEvYiwiJSI6KGEsYik9PmElYiwiPCI6KGEsYik9PmE8YiwiPiI6KGEsYik9PmE+YiwiPD0iOihhLGIpPT5hPD1iLCI+PSI6KGEsYik9PmE+PWIsIj09IjpzYW1lLCIhPSI6KGEsYik9PiFzYW1lKGEsYiksYW5kOihhLGIpPT5Cb29sZWFuKGEmJmIpLG9yOihhLGIpPT5Cb29sZWFuKGF8fGIpfTsKICBjbGFzcyBSZXR1cm57Y29uc3RydWN0b3IodmFsdWUpe3RoaXMudmFsdWU9dmFsdWU7fX0KICBhc3luYyBmdW5jdGlvbiBleGVjdXRlKHNvdXJjZSxob3N0LHNlc3Npb24pewogICAgY29uc3QgYnV0dG9ucz1bXTtsZXQgbGFzdD0tMTtjb25zdCByb290PXNlc3Npb24/LnNjb3BlfHxPYmplY3QuY3JlYXRlKG51bGwpOwogICAgZnVuY3Rpb24gZmluZChzY29wZSxuYW1lKXtpZighKG5hbWUgaW4gc2NvcGUpKXRocm93IG5ldyBFcnJvcignIicrbmFtZSsnIiBpcyBub3QgZGVmaW5lZCcpO3doaWxlKCFPYmplY3QuaGFzT3duKHNjb3BlLG5hbWUpKXNjb3BlPU9iamVjdC5nZXRQcm90b3R5cGVPZihzY29wZSk7cmV0dXJuIHNjb3BlO30KICAgIGFzeW5jIGZ1bmN0aW9uIHJ1bihub2RlLHNjb3BlKXsKICAgICAgaWYoaG9zdC5zaG91bGRTdG9wPy4oKSl0aHJvdyBuZXcgRXJyb3IoIkV4ZWN1dGlvbiBzdG9wcGVkLiIpOwogICAgICBpZihBcnJheS5pc0FycmF5KG5vZGUpKXtmb3IoY29uc3QgbiBvZiBub2RlKWF3YWl0IHJ1bihuLHNjb3BlKTtyZXR1cm47fQogICAgICBzd2l0Y2gobm9kZS50eXBlKXsKICAgICAgICBjYXNlInZhbHVlIjpyZXR1cm4gbm9kZS52YWx1ZTsKICAgICAgICBjYXNlInZhciI6cmV0dXJuIGZpbmQoc2NvcGUsbm9kZS5uYW1lKVtub2RlLm5hbWVdOwogICAgICAgIGNhc2UibGV0IjpzY29wZVtub2RlLm5hbWVdPWF3YWl0IHJ1bihub2RlLnZhbHVlLHNjb3BlKTtyZXR1cm47CiAgICAgICAgY2FzZSJhc3NpZ24iOmZpbmQoc2NvcGUsbm9kZS5uYW1lKVtub2RlLm5hbWVdPWF3YWl0IHJ1bihub2RlLnZhbHVlLHNjb3BlKTtyZXR1cm47CiAgICAgICAgY2FzZSJwcmludCI6aG9zdC5wcmludChTdHJpbmcoYXdhaXQgcnVuKG5vZGUudmFsdWUsc2NvcGUpKSk7cmV0dXJuOwogICAgICAgIGNhc2Uic2NyZWVuIjp7Y29uc3QgaWQ9WyJoZWFkaW5nIiwidGV4dCIsImltYWdlIiwiaW5wdXQiXS5pbmNsdWRlcyhub2RlLndoYXQpP2J1dHRvbnMubGVuZ3RoOnVuZGVmaW5lZDtob3N0LmRyYXcoe3doYXQ6bm9kZS53aGF0LHZhbHVlOlN0cmluZyhhd2FpdCBydW4obm9kZS52YWx1ZSxzY29wZSkpLGlkfSk7aWYoaWQhPT11bmRlZmluZWQpe2xhc3Q9aWQ7YnV0dG9ucy5wdXNoKHtib2R5OltdLHNjb3BlfSk7fXJldHVybjt9CiAgICAgICAgY2FzZSJsaW5rIjp7Y29uc3QgaWQ9YnV0dG9ucy5sZW5ndGg7aG9zdC5kcmF3KHt3aGF0OiJsaW5rIix2YWx1ZTpTdHJpbmcoYXdhaXQgcnVuKG5vZGUubGFiZWwsc2NvcGUpKSx1cmw6U3RyaW5nKGF3YWl0IHJ1bihub2RlLnVybCxzY29wZSkpLGlkfSk7bGFzdD1pZDtidXR0b25zLnB1c2goe2JvZHk6W10sc2NvcGV9KTtyZXR1cm47fQogICAgICAgIGNhc2Uic3R5bGUiOmhvc3QuZHJhdyh7d2hhdDoic3R5bGUiLHByb3BlcnR5OlN0cmluZyhhd2FpdCBydW4obm9kZS5wcm9wZXJ0eSxzY29wZSkpLHZhbHVlOlN0cmluZyhhd2FpdCBydW4obm9kZS52YWx1ZSxzY29wZSkpfSk7cmV0dXJuOwogICAgICAgIGNhc2UicGFnZSI6aG9zdC5kcmF3KHt3aGF0OiJwYWdlIix2YWx1ZTpTdHJpbmcoYXdhaXQgcnVuKG5vZGUubmFtZSxzY29wZSkpfSk7cmV0dXJuOwogICAgICAgIGNhc2UiY29udGFpbmVyIjpob3N0LmRyYXcoe3doYXQ6ImNvbnRhaW5lciIsYWN0aW9uOiJzdGFydCJ9KTthd2FpdCBydW4obm9kZS5ib2R5LHNjb3BlKTtob3N0LmRyYXcoe3doYXQ6ImNvbnRhaW5lciIsYWN0aW9uOiJlbmQifSk7cmV0dXJuOwogICAgICAgIGNhc2Uib25DbGljayI6aWYobGFzdDwwKXRocm93IG5ldyBFcnJvcigib24gY2xpY2sgbXVzdCBjb21lIGFmdGVyIGFuIGVsZW1lbnQiKTtidXR0b25zW2xhc3RdPXtib2R5Om5vZGUuYm9keSxzY29wZX07cmV0dXJuOwogICAgICAgIGNhc2UiYnV0dG9uIjp7Y29uc3QgaWQ9YnV0dG9ucy5sZW5ndGg7aG9zdC5kcmF3KHt3aGF0OiJidXR0b24iLHZhbHVlOlN0cmluZyhhd2FpdCBydW4obm9kZS5sYWJlbCxzY29wZSkpLGlkfSk7bGFzdD1pZDtidXR0b25zLnB1c2goe2JvZHk6bm9kZS5ib2R5LHNjb3BlfSk7cmV0dXJuO30KICAgICAgICBjYXNlIm5vdCI6cmV0dXJuICFhd2FpdCBydW4obm9kZS52YWx1ZSxzY29wZSk7CiAgICAgICAgY2FzZSJvcCI6e2NvbnN0IGE9YXdhaXQgcnVuKG5vZGUubGVmdCxzY29wZSk7aWYobm9kZS5vcD09PSJhbmQiJiYhYSlyZXR1cm4gZmFsc2U7aWYobm9kZS5vcD09PSJvciImJmEpcmV0dXJuIHRydWU7cmV0dXJuIG9wc1tub2RlLm9wXShhLGF3YWl0IHJ1bihub2RlLnJpZ2h0LHNjb3BlKSk7fQogICAgICAgIGNhc2UiYXNrIjpyZXR1cm4gc2NvcGUuYW5zd2VyPWF3YWl0IGhvc3QuYXNrKFN0cmluZyhhd2FpdCBydW4obm9kZS5wcm9tcHQsc2NvcGUpKSk7CiAgICAgICAgY2FzZSJyZXBlYXQiOntjb25zdCBuPWF3YWl0IHJ1bihub2RlLnRpbWVzLHNjb3BlKTtmb3IobGV0IGk9MDtpPG47aSsrKWF3YWl0IHJ1bihub2RlLmJvZHksc2NvcGUpO3JldHVybjt9CiAgICAgICAgY2FzZSJpZiI6YXdhaXQgcnVuKGF3YWl0IHJ1bihub2RlLnRlc3Qsc2NvcGUpP25vZGUuYm9keTpub2RlLm90aGVyLHNjb3BlKTtyZXR1cm47CiAgICAgICAgY2FzZSJ3aGlsZSI6e2xldCBndWFyZD0wO3doaWxlKGF3YWl0IHJ1bihub2RlLnRlc3Qsc2NvcGUpKXtpZigrK2d1YXJkPjEwMDAwMCl0aHJvdyBuZXcgRXJyb3IoIkxvb3Agc3RvcHBlZDogdG9vIG1hbnkgcmVwZXRpdGlvbnMuIik7YXdhaXQgcnVuKG5vZGUuYm9keSxzY29wZSk7fXJldHVybjt9CiAgICAgICAgY2FzZSJmdW5jIjpzY29wZVtub2RlLm5hbWVdPXsuLi5ub2RlLHNjb3BlfTtyZXR1cm47CiAgICAgICAgY2FzZSJyZXR1cm4iOnRocm93IG5ldyBSZXR1cm4oYXdhaXQgcnVuKG5vZGUudmFsdWUsc2NvcGUpKTsKICAgICAgICBjYXNlImNhbGwiOntpZihub2RlLm5hbWU9PT0iYWkiKXtpZihub2RlLmFyZ3MubGVuZ3RoIT09MSl0aHJvdyBuZXcgRXJyb3IoImFpKCkgZXhwZWN0cyBleGFjdGx5IG9uZSBwcm9tcHQuIik7aWYodHlwZW9mIGhvc3QuYWkhPT0iZnVuY3Rpb24iKXRocm93IG5ldyBFcnJvcigiQUkgaXMgdW5hdmFpbGFibGUgaW4gdGhpcyBTcGFyayBlbnZpcm9ubWVudC4iKTtyZXR1cm4gYXdhaXQgaG9zdC5haShTdHJpbmcoYXdhaXQgcnVuKG5vZGUuYXJnc1swXSxzY29wZSkpKTt9Y29uc3QgZm49ZmluZChzY29wZSxub2RlLm5hbWUpW25vZGUubmFtZV07aWYoZm4/LnR5cGUhPT0iZnVuYyIpdGhyb3cgbmV3IEVycm9yKCciJytub2RlLm5hbWUrJyIgaXMgbm90IGEgZnVuY3Rpb24nKTtjb25zdCBsb2NhbD1PYmplY3QuY3JlYXRlKGZuLnNjb3BlKTtmb3IobGV0IGk9MDtpPGZuLnBhcmFtcy5sZW5ndGg7aSsrKWxvY2FsW2ZuLnBhcmFtc1tpXV09YXdhaXQgcnVuKG5vZGUuYXJnc1tpXT8/e3R5cGU6InZhbHVlIix2YWx1ZTowfSxzY29wZSk7dHJ5e2F3YWl0IHJ1bihmbi5ib2R5LGxvY2FsKTt9Y2F0Y2goZSl7aWYoZSBpbnN0YW5jZW9mIFJldHVybilyZXR1cm4gZS52YWx1ZTt0aHJvdyBlO31yZXR1cm4gMDt9CiAgICAgIH0KICAgIH0KICAgIGNvbnN0IHByb2dyYW09cGFyc2UobGV4KHNvdXJjZSkpO2F3YWl0IHJ1bihwcm9ncmFtLHJvb3QpOwogICAgcmV0dXJue3J1bkNsaWNrOmFzeW5jIGlkPT57Y29uc3QgYj1idXR0b25zW2lkXTtpZihiKWF3YWl0IHJ1bihiLmJvZHksYi5zY29wZSk7fSxidXR0b25Db3VudDpidXR0b25zLmxlbmd0aCxzY29wZTpyb290fTsKICB9CiAgZ2xvYmFsLlNwYXJrQ29yZT17bGV4LHBhcnNlLGV4ZWN1dGUsY3JlYXRlU2Vzc2lvbjooKT0+KHtzY29wZTpPYmplY3QuY3JlYXRlKG51bGwpfSl9Owp9KSh3aW5kb3cpOwo=";
  function exportWebsite(){
    const source=readSource();
    const coreCode=decodeURIComponent(Array.from(atob(EMBEDDED_SPARK_CORE),c=>"%"+c.charCodeAt(0).toString(16).padStart(2,"0")).join(""));
    const runtime='(function(){const source=__SPARK_SOURCE__;const root=document.body;let stack=[root],last=null,engine=null;document.body.style.cssText="margin:0;padding:24px;min-height:100vh;box-sizing:border-box;font-family:system-ui,Arial,sans-serif";function draw({what,value,id,url,action,property}){if(what==="page"){document.title=value;root.replaceChildren();stack=[root];last=null;return;}if(what==="title"||what==="window"){document.title=value;return;}if(what==="background"){root.style.background=value;return;}if(what==="container"){if(action==="start"){const box=document.createElement("div");box.style.cssText="padding:16px;margin:12px 0;border:1px solid #ccd2dc;border-radius:10px";stack[stack.length-1].append(box);stack.push(box);last=box;}else if(stack.length>1)stack.pop();return;}if(what==="style"){if(last){last.style.setProperty(property,value);if(property==="text-align"&&/^(BUTTON|IMG|INPUT)$/.test(last.tagName)){last.style.display="block";last.style.marginLeft=value==="left"?"0":"auto";last.style.marginRight=value==="right"?"0":"auto";}}return;}let el;if(what==="heading")el=document.createElement("h1");else if(what==="text")el=document.createElement("p");else if(what==="button")el=document.createElement("button");else if(what==="image"){el=document.createElement("img");el.src=value;el.alt="";}else if(what==="link"){el=document.createElement("a");el.href=url;el.textContent=value;}else if(what==="input"){el=document.createElement("input");el.placeholder=value;el.type="text";}else return;if(!["image","link","input"].includes(what))el.textContent=value;if(what==="button"){el.type="button";el.style.cssText="padding:10px 18px;margin:6px 0;border:0;border-radius:7px;background:#2563eb;color:white;cursor:pointer";}if(id!==undefined)el.dataset.sparkId=String(id);stack[stack.length-1].append(el);last=el;}const host={print:value=>console.log(value),ask:question=>new Promise(resolve=>{const box=askBox(document,stack[stack.length-1],question,answer=>{box.remove();resolve(answer!==""&&!Number.isNaN(Number(answer))?Number(answer):answer);});}),draw,ai:async prompt=>{const response=await fetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:String(prompt)})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Spark AI request failed.");return data.answer;},shouldStop:()=>false};SparkCore.execute(source,host).then(result=>{engine=result;document.addEventListener("click",event=>{const el=event.target.closest("[data-spark-id]");if(el&&engine)engine.runClick(Number(el.dataset.sparkId)).catch(error=>console.error(error));});}).catch(error=>{const pre=document.createElement("pre");pre.textContent="Spark error: "+error.message;root.append(pre);console.error(error);});})();';
    const boot=askBox.toString()+";"+runtime.replace("__SPARK_SOURCE__",()=>JSON.stringify(source));
    const safeCore=coreCode.split("</script").join("<\\/script");
    const safeBoot=boot.split("</script").join("<\\/script");
    const bundle='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spark Website</title><style>body{color:#222}img{max-width:100%;height:auto}input{padding:10px;border:1px solid #aaa;border-radius:6px}a{color:#2563eb}</style></head><body><script>'+safeCore+'</script><script>'+safeBoot+'</script></body></html>';
    const blob=new Blob([bundle],{type:"text/html;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=(currentName.endsWith(".spk")?currentName.slice(0,-4):currentName)+".html";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
    log("[Exported standalone website: "+a.download+"]");
  }
  function saveFile(){if(!currentSupported){log("[Cannot save an unsupported file in Spark.]");return;}const blob=new Blob([readSource()],{type:"text/plain;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=/\.(spk|spc)$/i.test(currentName)?currentName:currentName+".spk";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);dirty=false;updateName();log("[Downloaded "+a.download+"]");}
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
      const result=await SparkCore.execute(command,{print:log,ask,draw,ai:requestAI,shouldStop:()=>false},terminalSession);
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
  $("export").onclick=exportWebsite;$("new").onclick=newFile;$("open").onclick=openFile;$("save").onclick=saveFile;$("run").onclick=()=>run();$("stop").onclick=()=>{stop();log("[Stopped]");};
  
  const docs = [
    ['print', 'Shows words or a value in the terminal.', 'print "hello"\nprint 2 + 3'],
    ['ask', 'Asks a question and waits for an answer. Store the answer in a variable.', 'var name = ask "your name?"\nprint name'],
    ['ai', 'Sends a prompt to Spark AI and returns its response. Requires AI settings on the Spark server.', 'let answer = ai("Explain gravity simply")\\nprint answer'],
    ['AI provider setup', 'Configure the Spark server with Groq or Gemini. In Render, open your Spark server service, choose Environment, and add the variables below. Save changes and wait for the service to redeploy. Never put API keys in Spark code, browser code, exported HTML, or GitHub.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b\nGROQ_API_KEY=your-private-key'],
    ['Find an AI model', 'For Groq, open Groq Console and go to Models or the model list. Choose a model that supports text generation or chat completions, then copy its exact model ID into AI_MODEL. Do not choose text-to-speech, transcription, or audio-only models for ai(). Example text model ID: openai/gpt-oss-120b. Model availability can change.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b'],
    ['Groq setup', 'Create a Groq API key in Groq Console. In the Spark server environment, set AI_PROVIDER to groq, AI_MODEL to a text-generation model ID, and GROQ_API_KEY to your private key. Keep the key secret. Example model ID shown below; check Groq Console to confirm it is currently available to your account.', 'AI_PROVIDER=groq\nAI_MODEL=openai/gpt-oss-120b\nGROQ_API_KEY=your-private-key'],
    ['Gemini setup', 'Create a Gemini API key in Google AI Studio. In the Spark server environment, set AI_PROVIDER to gemini, AI_MODEL to a Gemini model ID available to your account, and GEMINI_API_KEY to your private key. Do not set the Groq provider at the same time.', 'AI_PROVIDER=gemini\nAI_MODEL=your-gemini-model-id\nGEMINI_API_KEY=your-private-key'],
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
    ['style', 'Changes the last created element using a CSS property and value.', 'button "Blue button"\nstyle "background" "blue"'],
    ['on click', 'Runs Spark code when the last created element is clicked.', 'button "Click me"\non click {\n  print "You clicked it!"\n}'],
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
  const spcDocs = [
    ["SPC overview","A .spc file controls the appearance of a Spark project. Keep program logic in .spk and presentation rules in .spc.","# main.spc\ntheme \"dark\"\nbackground \"#171421\"\ncolor \"#ffffff\"\nfont \"Nunito\""],
    ["background","Sets the page or selected component background. Use a hexadecimal color code.","background \"#171421\""],
    ["background-image","Sets a background image from an HTTP or HTTPS image URL.","background-image \"https://example.com/background.png\""],
    ["color","Sets a text color using a hexadecimal color code.","color \"#ffffff\""],
    ["theme","Selects a built-in or custom theme.","theme \"dark\""],
    ["opacity","Sets transparency from 0 to 1.","opacity 0.85"],
    ["border / border-color / border-width","Controls the border, its hexadecimal color, and thickness.","border 1\nborder-color \"#8b5cf6\"\nborder-width 2"],
    ["radius","Rounds component corners.","radius 12"],
    ["shadow","Adds a component shadow.","shadow \"medium\""],
    ["blur","Applies a blur effect.","blur 8"],
    ["visibility / display / overflow","Controls visibility, display mode, and overflowing content.","visibility \"visible\"\ndisplay \"flex\"\noverflow \"auto\""],
    ["font / font-size / font-weight / font-style","Controls font family, size, weight, and style.","font \"Nunito\"\nfont-size 18\nfont-weight \"bold\""],
    ["text-align / text-decoration / text-transform","Controls text alignment and decoration.","text-align \"center\"\ntext-decoration \"none\"\ntext-transform \"uppercase\""],
    ["letter-spacing / line-height / word-spacing","Controls text spacing and line height.","letter-spacing 1\nline-height 1.5\nword-spacing 2"],
    ["text-shadow / text-overflow / text-wrap","Controls text shadow, clipping, and wrapping.","text-shadow \"soft\"\ntext-overflow \"ellipsis\"\ntext-wrap \"wrap\""],
    ["position / top / bottom / left / right","Controls element positioning.","position \"relative\"\ntop 8\nleft 12"],
    ["width / height / min-width / max-width","Controls element dimensions.","width 100%\nmax-width 900"],
    ["min-height / max-height / margin / padding","Controls size limits and spacing.","min-height 120\nmargin 12\npadding 16"],
    ["align / justify / direction / gap","Controls layout alignment and spacing.","direction \"row\"\nalign \"center\"\njustify \"space-between\"\ngap 12"],
    ["z-index","Controls which overlapping element appears in front.","z-index 5"],
    ["button-style / input-style / container-style / card-style","Applies component presets for common interface elements.","button-style \"primary\"\ninput-style \"outlined\""],
    ["panel-style / menu-style / dropdown-style","Customizes panels, menus, and dropdowns.","panel-style \"glass\"\nmenu-style \"dark\""],
    ["checkbox-style / slider-style / tooltip-style / modal-style","Customizes common controls and overlays.","checkbox-style \"rounded\"\nmodal-style \"centered\""],
    ["scrollbar-style / icon-style / image-style","Customizes scrollbars, icons, and images.","scrollbar-style \"thin\"\nimage-style \"rounded\""],
    ["hover / active / focus / disabled","Defines component appearance for interaction states.","hover {\n  background \"#a78bfa\"\n}"],
    ["selected / checked","Defines selected and checked states.","selected { color \"#ffffff\" }"],
    ["transition / transition-speed","Controls how style changes animate.","transition \"smooth\"\ntransition-speed \"fast\""],
    ["cursor / transform / rotate / scale","Controls pointer appearance and element transforms.","cursor \"pointer\"\nscale 1.05\nrotate 2"],
    ["animation / animation-speed / animation-delay","Applies and configures an animation.","animation \"fade-in\"\nanimation-speed \"medium\""],
    ["fade-in / fade-out / slide-in / slide-out","Convenience animation commands.","fade-in\nslide-in"],
    ["bounce / pulse / shake / spin / glow","Convenience motion and glow effects.","pulse\nglow"],
    ["outline / filter / brightness / saturation / contrast / grayscale","Controls outlines and visual filters.","outline \"#8b5cf6\"\nbrightness 1.1"],
    ["screen / mobile / tablet / desktop / orientation","Targets device types and screen orientation.","mobile {\n  width 100%\n}"],
    ["breakpoint / hide-on / show-on","Defines responsive breakpoints and visibility rules.","breakpoint 768\nhide-on \"mobile\""],
    ["responsive-width / responsive-height","Sets dimensions that adapt to available screen space.","responsive-width 100%\nresponsive-height 100vh"],
    ["window-background / window-border / window-radius / window-shadow","Customizes app-style window surfaces.","window-background \"#171421\"\nwindow-radius 16"],
    ["window-size / window-position / titlebar","Customizes window dimensions, placement, and title bar.","window-size 1100 720\ntitlebar \"dark\""],
    ["sidebar / toolbar / navigation","Customizes common application regions.","sidebar { background \"#201a32\" }"],
    ["terminal-background / terminal-color / terminal-font / terminal-size","Customizes terminal appearance.","terminal-background \"#090812\"\nterminal-color \"#ffffff\""],
    ["terminal-cursor / terminal-prompt / terminal-selection / terminal-scrollbar","Customizes terminal interaction details.","terminal-prompt \"⚡\"\nterminal-cursor \"block\""],
    ["terminal-error-color / terminal-success-color","Sets terminal status colors using hexadecimal codes.","terminal-error-color \"#ff5555\"\nterminal-success-color \"#55dd99\""],
    ["selector","Targets an element or component for styling.","selector \"button\" {\n  radius 12\n}"],
    ["class / apply","Defines reusable styles and applies them to components.","class \"primary\" { color \"#ffffff\" }\napply \"primary\""],
    ["inherit / reset / default","Inherits or resets style values.","inherit \"button\"\nreset"],
    ["variable","Defines a reusable customization value.","variable \"accent\" \"#8b5cf6\""],
    ["import","Loads another SPC customization file.","import \"./shared.spc\""],
    ["override / important","Controls style precedence.","override color \"#ffffff\""],
    ["platform / accessibility","Targets a platform or configures accessibility-related presentation.","platform \"desktop\" {\n  font-size 16\n}\naccessibility \"high-contrast\""]
  ];
  let helpMode = "spk";
  const docKinds = {'print':'output','ask':'output','let / var':'vars','if / else':'flow','is / !is':'flow','and / or / not':'flow','repeat':'flow','while':'flow','func / return':'func','window':'elements','page':'elements','title':'elements','heading':'elements','text':'elements','image':'elements','link':'elements','input':'elements','container':'elements','button':'elements','on click':'behavior','background':'styling','style':'styling','color':'styling','size':'styling','font':'styling','align':'styling','round':'styling'};
  function showDocs(){
    const wanted=$("search").value.trim().toLowerCase();
    const activeDocs=helpMode==="spc"?spcDocs:docs;\n    const found=activeDocs.filter(d=>d.join(" ").toLowerCase().includes(wanted));
    $("list").innerHTML=found.map(([name,about,example])=>'<article class="doc-result"><h3 class="'+(docKinds[name]||"")+'">Command: '+escapeHTML(name)+'</h3><p><strong>What it does:</strong> '+escapeHTML(about)+'</p><p><strong>Example:</strong></p><pre>'+escapeHTML(example)+'</pre></article>').join("")||'<p class="empty">No matches. Try a command name like <b>print</b>, <b>repeat</b>, or <b>button</b>.</p>';
  }
  function setHelpMode(mode){helpMode=mode;const spk=mode==="spk";$("helpSpk").classList.toggle("!bg-[#29233f]",spk);$("helpSpc").classList.toggle("!bg-[#29233f]",!spk);$("search").placeholder=spk?"Search SPK commands…":"Search SPC commands…";$("legend").innerHTML=spk?"<span><b class=vars>Blue</b> variables</span><span><b class=output>Yellow</b> output</span><span><b class=flow>Purple</b> flow</span><span><b class=func>Orange</b> functions</span><span><b class=elements>Green</b> elements</span><span><b class=behavior>Pink</b> behavior</span><span><b class=styling>Cyan</b> styling</span>":"<span style=\"color:#c4a1ff\">Pastel purple: commands</span><span style=\"color:#a8d8ff\">Pastel blue: values</span><span style=\"color:#f6a6c1\">Pastel pink: hex colors</span><span style=\"color:#b8e6c1\">Pastel green: numbers</span>";showDocs();}\n  function openHelp(){ $("help").hidden=false;setHelpMode(helpMode);$("search").focus(); }

  $("helpBtn").onclick=openHelp;$("docsShortcut").onclick=openHelp;$("closeHelp").onclick=()=>$("help").hidden=true;$("helpSpk").onclick=()=>setHelpMode("spk");$("helpSpc").onclick=()=>setHelpMode("spc");$("search").addEventListener("input",showDocs);$("help").addEventListener("click",e=>{if(e.target===$("help"))$("help").hidden=true;});
  code.addEventListener("input",()=>{if(!currentSupported)return;dirty=true;updateName();paint();});
  code.addEventListener("keydown",event=>{
    if(event.key==="Tab"||event.key==="Enter"){event.preventDefault();insertTextAtCaret(event.key==="Tab"?"  ":"\n");}
  });
  code.addEventListener("paste",event=>{
    event.preventDefault();insertTextAtCaret(event.clipboardData.getData("text/plain"));
  });
  document.addEventListener("keydown",event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s"){event.preventDefault();saveFile();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="o"){event.preventDefault();openFile();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="f"){event.preventDefault();openHelp();}if(event.key==="F5"){event.preventDefault();run();}if(event.key==="Escape")$("help").hidden=true;});
  paint();updateName();ps.textContent=">";clearPreview();
})();
