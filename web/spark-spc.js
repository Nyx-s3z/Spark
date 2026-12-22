// Spark Customization language: tokenizer, parser, validator, and DOM style applicator.
(function(global){
  const properties={
    background:"background", "background-image":"background-image",color:"color",opacity:"opacity",border:"border", "responsive-width":"width","responsive-height":"height", "border-color":"border-color","border-width":"border-width",radius:"border-radius",shadow:"box-shadow",blur:"backdrop-filter",visibility:"visibility",display:"display",overflow:"overflow",
    font:"font-family","font-size":"font-size","font-weight":"font-weight","font-style":"font-style","text-align":"text-align","text-decoration":"text-decoration","text-transform":"text-transform","letter-spacing":"letter-spacing","line-height":"line-height","text-shadow":"text-shadow","word-spacing":"word-spacing","text-overflow":"text-overflow","text-wrap":"text-wrap",
    position:"position",top:"top",bottom:"bottom",left:"left",right:"right",width:"width",height:"height","min-width":"min-width","max-width":"max-width","min-height":"min-height","max-height":"max-height",margin:"margin",padding:"padding",align:"align-items",justify:"justify-content",direction:"flex-direction",gap:"gap","z-index":"z-index",
    transition:"transition","transition-speed":"transition-duration",cursor:"cursor",transform:"transform",rotate:"rotate",scale:"scale",outline:"outline",filter:"filter",brightness:"filter",saturation:"filter",contrast:"filter",grayscale:"filter",
    "terminal-background":"background","terminal-color":"color","terminal-font":"font-family","terminal-size":"font-size","terminal-cursor":"caret-color","terminal-selection":"accent-color","terminal-scrollbar":"scrollbar-color","terminal-error-color":"--spc-error-color","terminal-success-color":"--spc-success-color",
    "window-background":"background","window-border":"border","window-radius":"border-radius","window-shadow":"box-shadow","titlebar":"--spc-titlebar","sidebar":"--spc-sidebar","toolbar":"--spc-toolbar","navigation":"--spc-navigation"
  };
  const known=new Set(Object.keys(properties).concat(["theme","button-style","input-style","container-style","card-style","panel-style","menu-style","dropdown-style","checkbox-style","slider-style","tooltip-style","modal-style","scrollbar-style","icon-style","image-style","animation","animation-speed","animation-delay","fade-in","fade-out","slide-in","slide-out","bounce","pulse","shake","spin","glow","screen","mobile","tablet","desktop","orientation","breakpoint","hide-on","show-on","responsive-width","responsive-height","window-size","window-position","class","apply","inherit","reset","default","variable","import","override","important","platform","accessibility","hover","active","focus","disabled","selected","checked","selector"]));
  function lex(source){
    const out=[];let i=0,line=1;
    const push=(type,value,at,l)=>out.push({type,value,at,line:l});
    while(i<source.length){
      const at=i,l=line,c=source[i];
      if(/\s/.test(c)){let value="";while(i<source.length&&/\s/.test(source[i])){if(source[i]==="\n")line++;value+=source[i++];}push("space",value,at,l);continue;}
      if(c==="#"&&source[i+1]!=="#"&&!/^#[0-9a-f]{3,4}(?:[0-9a-f]{2}){0,2}(?![\w-])/i.test(source.slice(i))){let value="";while(i<source.length&&source[i]!=="\n")value+=source[i++];push("comment",value,at,l);continue;}
      if(c==="#"&&source[i+1]==="#"){let value="";while(i<source.length&&source[i]!=="\n")value+=source[i++];push("comment",value,at,l);continue;}
      if(c==="/"&&source[i+1]==="/"){let value="";while(i<source.length&&source[i]!=="\n")value+=source[i++];push("comment",value,at,l);continue;}
      if(c==='"'||c==="'"){const q=c;i++;let value="";while(i<source.length&&source[i]!==q){if(source[i]==="\\"){i++;const e=source[i];value+=e==="n"?"\n":e==="t"?"\t":e||"";i++;}else{if(source[i]==="\n")line++;value+=source[i++];}}if(source[i]!==q)throw Object.assign(new Error("Line "+l+": missing closing quote"),{at});i++;push("string",value,at,l);continue;}
      if(c==="#"&&/^#[0-9a-f]{3,4}(?:[0-9a-f]{2}){0,2}(?![\w-])/i.test(source.slice(i))){const m=source.slice(i).match(/^#[0-9a-fA-F]{3,4}(?:[0-9a-fA-F]{2}){0,2}/)[0];i+=m.length;push("color",m,at,l);continue;}
      const number=source.slice(i).match(/^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|vh|vw|%)?/i);if(number){i+=number[0].length;push("number",number[0],at,l);continue;}
      const word=source.slice(i).match(/^[A-Za-z_][\w-]*/);if(word){i+=word[0].length;push("word",word[0],at,l);continue;}
      if("{};,:".includes(c)){i++;push("punct",c,at,l);continue;}
      throw Object.assign(new Error('Line '+l+': unexpected character "'+c+'"'),{at});
    }
    out.push({type:"eof",value:"",at:source.length,line});return out;
  }
  function parse(tokens){
    tokens=tokens.filter(t=>t.type!=="space"&&t.type!=="comment");
    let p=0;const peek=()=>tokens[p],take=()=>tokens[p++],is=v=>peek().value===v;
    const fail=message=>{const t=peek();throw Object.assign(new Error("Line "+t.line+": "+message),{at:t.at});};
    function values(){const a=[];while(peek().type!=="eof"&&![";","}","{"].includes(peek().value)&&peek().line===tokens[p-1].line){a.push(take());}return a;}
    function block(){if(!is("{"))fail('expected "{"');take();const body=[];while(!is("}")){if(peek().type==="eof")fail('expected "}"');body.push(statement());}take();return body;}
    function statement(){
      const t=take();if(t.type!=="word")fail("expected a customization command");
      const name=t.value.toLowerCase();
      if(!known.has(name))throw Object.assign(new Error("Line "+t.line+': unknown SPC command "'+name+'"'),{at:t.at});
      if(["selector","class","mobile","tablet","desktop","screen","platform","hover","active","focus","disabled","selected","checked"].includes(name)){
        let target=null;if(!is("{")){const v=take();target=v.value;}
        return{type:"block",name,target,body:block(),line:t.line};
      }
      if(name==="reset"||name==="default"||["fade-in","fade-out","slide-in","slide-out","bounce","pulse","shake","spin","glow"].includes(name))return{type:"rule",name,values:[],line:t.line};
      const vals=values();if(!vals.length&&name!=="important")fail('expected a value after "'+name+'"');
      if(is(";"))take();
      if(name==="variable"&&vals.length<2)throw Object.assign(new Error("Line "+t.line+": variable needs a name and value"),{at:t.at});
      if(name==="selector"||name==="class")fail("expected a style block");
      return{type:"rule",name,values:vals,line:t.line};
    }
    const body=[];while(peek().type!=="eof")body.push(statement());return body;
  }
  const cssValue=values=>values.map(t=>t.value).join(" ");
  function compile(ast){
    const rules=[],vars={},classes={};let globalRules=[];
    const state={hover:":hover",active:":active",focus:":focus",disabled:":disabled",selected:":checked",checked:":checked"};
    function declarations(nodes){
      const d={};for(const n of nodes){if(n.type==="rule"){
        let prop=properties[n.name],value=cssValue(n.values);
        if(n.name==="variable"){vars[n.values[0].value]=cssValue(n.values.slice(1));continue;}
        if(n.name==="apply"){Object.assign(d,classes[n.values[0]?.value]||{});continue;}
        if(n.name==="theme"){if(value==="dark"){d.color="#f8fafc";d.background="#171421";}else if(value==="light"){d.color="#20202a";d.background="#ffffff";}continue;}
        if(n.name==="background-image"&&!/^url\(/i.test(value))value='url("'+value.replace(/"/g,"%22")+'")';
        if(n.name==="radius"||n.name==="border-width"||n.name==="font-size"||n.name==="top"||n.name==="bottom"||n.name==="left"||n.name==="right"||n.name==="width"||n.name==="height"||n.name==="min-width"||n.name==="max-width"||n.name==="min-height"||n.name==="max-height"||n.name==="margin"||n.name==="padding"||n.name==="gap"||n.name==="letter-spacing"||n.name==="word-spacing"||n.name==="transition-speed"||n.name==="animation-delay"){if(/^[-\d.]+$/.test(value))value+="px";}
        if(["color","background","border-color","outline","terminal-color","terminal-background","terminal-error-color","terminal-success-color","window-background"].includes(n.name)&&!/^#[0-9a-f]{3,8}$/i.test(value))throw new Error("Line "+n.line+": "+n.name+" requires a hexadecimal color.");
        if(n.name==="brightness"||n.name==="saturation"||n.name==="contrast"||n.name==="grayscale")value=n.name+"("+value+")";
        if(n.name==="rotate")value="rotate("+value+( /deg$/.test(value)?"":"deg")+")";
        if(n.name==="scale")value="scale("+value+")";
        if(n.name==="transform"){} 
        if(n.name==="animation")d.animation=value;
        else if(n.name==="animation-speed")d["animation-duration"]=value;
        else if(n.name==="animation-delay")d["animation-delay"]=value;
        else if(n.name==="fade-in"||n.name==="fade-out"||n.name==="slide-in"||n.name==="slide-out"||["bounce","pulse","shake","spin"].includes(n.name))d.animation=n.name+" .5s ease both";
        else if(n.name==="glow")d["box-shadow"]="0 0 18px currentColor";
        else if(n.name==="shadow"&&!/\d/.test(value))d["box-shadow"]=value==="soft"?"0 4px 18px #0002":value==="medium"?"0 8px 28px #0003":"0 12px 40px #0004";
        else if(n.name.endsWith("-style")){const map={primary:"background:#8b5cf6;color:#fff;border:0",outlined:"background:transparent;border:1px solid currentColor",glass:"background:#ffffff18;backdrop-filter:blur(12px)",dark:"background:#171421;color:#fff",rounded:"border-radius:999px",thin:"scrollbar-width:thin",centered:"margin:auto"};const style=map[value];if(style)style.split(";").forEach(pair=>{const [k,v]=pair.split(":");d[k]=v;});}
        else if(prop)d[prop]=value;
      }else if(n.type==="block"&&state[n.name]){const nested=declarations(n.body);Object.entries(nested).forEach(([k,v])=>d["&"+state[n.name]+"|"+k]=v);}}
      return d;
    }
    function walk(nodes,selector){
      for(const n of nodes){
        if(n.type==="rule"){
          if(n.name==="variable")continue;
          if(n.name.startsWith("terminal-")){
            const target={"terminal-background":"#terminal","terminal-color":"#history","terminal-font":"#terminal","terminal-size":"#terminal","terminal-cursor":"#command","terminal-selection":"#terminal","terminal-scrollbar":"#terminal","terminal-error-color":"#history","terminal-success-color":"#history","terminal-prompt":"#ps"}[n.name]||"#terminal";
            rules.push({selector:target,declarations:declarations([n]),pseudo:{},studioOnly:true});
          }else if(n.name.startsWith("window-"))rules.push({selector:"#preview",declarations:declarations([n]),pseudo:{},studioOnly:true});
          else if(n.name==="apply"){const name=n.values[0]?.value;if(classes[name])rules.push({selector:"."+name,declarations:classes[name],pseudo:{}});}
          else globalRules.push(n);
        }else if(n.type==="block"){
          if(n.name==="selector"){
            const d=declarations(n.body),base={},pseudo={};
            for(const[k,v]of Object.entries(d)){if(k.startsWith("&")){const [s,prop]=k.slice(1).split("|");(pseudo[s]??={})[prop]=v;}else base[k]=v;}
            const aliases={heading:"h1",text:"p",image:"img"};rules.push({selector:aliases[n.target]||n.target||"body",declarations:base,pseudo});
          }else if(n.name==="class")classes[n.target]=declarations(n.body);
          else if(state[n.name]&&selector)rules.push({selector:selector+state[n.name],declarations:declarations(n.body),pseudo:{}});
          else if(["mobile","tablet","desktop","screen"].includes(n.name)){
            const min=n.name==="mobile"?0:n.name==="tablet"?600:n.name==="desktop"?900:Number(n.target)||0,max=n.name==="mobile"?599:n.name==="tablet"?899:99999;
            rules.push({media:"(min-width:"+min+"px) and (max-width:"+max+"px)",selector:"body",declarations:declarations(n.body),pseudo:{}});
          }else if(n.name==="platform"||n.name==="accessibility")rules.push({selector:"body",declarations:declarations(n.body),pseudo:{}});
        }
      }
    }
    walk(ast,null);return{rules,vars,classes,globalRules,body:declarations(globalRules)};
  }
  function apply(doc,source){
    const ast=parse(lex(source)),compiled=compile(ast),style=doc.getElementById("spark-spc-styles")||doc.createElement("style");style.id="spark-spc-styles";
    let css="@keyframes fade-in{from{opacity:0}to{opacity:1}}@keyframes fade-out{from{opacity:1}to{opacity:0}}@keyframes slide-in{from{transform:translateX(-12px);opacity:0}to{transform:translateX(0);opacity:1}}@keyframes slide-out{from{transform:translateX(0);opacity:1}to{transform:translateX(12px);opacity:0}}@keyframes bounce{50%{transform:translateY(-8px)}}@keyframes pulse{50%{opacity:.55}}@keyframes shake{25%{transform:translateX(-3px)}75%{transform:translateX(3px)}}@keyframes spin{to{transform:rotate(360deg)}}";const decl=d=>Object.entries(d).filter(([k])=>!k.startsWith("&")).map(([k,v])=>k+":"+v+";").join("");
    Object.entries(compiled.vars).forEach(([k,v])=>css+=":root{--"+k+":"+v+";}");
    compiled.rules.filter(r=>doc===global.document?r.studioOnly:!r.studioOnly).forEach(r=>{const body=decl(r.declarations);if(body)css+=(r.media?"@media "+r.media+"{":"")+r.selector+"{"+body+"}"+Object.entries(r.pseudo||{}).map(([s,d])=>r.selector+s+"{"+decl(d)+"}").join("")+(r.media?"}":"");});
    const body=decl(compiled.body);if(body&&doc!==global.document)css+="body{"+body+"}";
    style.textContent=css;if(!style.isConnected)doc.head.append(style);return{ast,css};
  }
  function declarationsForGlobal(nodes){const ast=compile(nodes);const d={};for(const r of ast.rules)Object.assign(d,r.declarations);return d;}
  global.SparkSPC={lex,parse,compile,apply,commands:Array.from(known)};
})(window);
