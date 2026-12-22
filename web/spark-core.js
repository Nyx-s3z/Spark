// Spark interpreter. Async execution supports prompts, requests, timers, and imports.
(function (global) {
  function lex(src) {
    const re = /\s+|#.*|(\d+(?:\.\d+)?)|"((?:\\.|[^"\\])*)"|([A-Za-z_]\w*)|(==|!=|<=|>=|[-+*\/%<>=(){},;!.\[\]:])|(.)/g;
    const tokens = [];
    let match, line = 1;
    while ((match = re.exec(src))) {
      const [raw, number, string, name, symbol, bad] = match;
      if (number) tokens.push({ type: "num", value: Number(number), line, at: match.index });
      else if (string !== undefined) tokens.push({ type: "str", value: string.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\"), line, at: match.index });
      else if (name) tokens.push({ type: "name", value: name, line, at: match.index });
      else if (symbol) tokens.push({ type: "sym", value: symbol, line, at: match.index });
      else if (bad) throw Object.assign(new Error(bad === '"' ? 'Line ' + line + ': missing the closing "' : 'Line ' + line + ': "' + bad + '" is not allowed here'), { at: match.index });
      line += raw.split("\n").length - 1;
    }
    tokens.push({ type: "end", value: "end of file", line, at: src.length });
    return tokens;
  }

  function parse(tokens) {
    let pos = 0;
    const peek = () => tokens[pos], next = () => tokens[pos++], is = value => peek().type !== "str" && peek().value === value;
    const fail = what => {
      const previous = tokens[pos - 1], token = peek(), bad = !previous || token.line === previous.line ? token : previous;
      throw Object.assign(new Error("Line " + bad.line + ": expected " + what + " here"), { at: bad.at });
    };
    const eat = value => is(value) ? next() : fail("a " + value);
    const ident = () => peek().type === "name" ? next().value : fail("a name");
    const dotted = () => { let name = ident(); while (is(".")) { next(); name += "." + ident(); } return name; };
    function block() {
      eat("{"); const body = [];
      while (!is("}")) { if (peek().type === "end") fail("a }"); body.push(statement()); }
      eat("}"); return body;
    }
    function list(item) {
      eat("("); const out = [];
      while (!is(")")) { out.push(item()); if (!is(")")) eat(","); }
      eat(")"); return out;
    }
    function objectLiteral() {
      eat("{"); const entries = {};
      while (!is("}")) {
        if (peek().type === "end") fail("a }");
        const key = peek().type === "str" ? next().value : ident();
        if (is(":") || is("=")) next();
        entries[key] = expr();
        if (is(",")) next();
        else if (!is("}") && peek().line === tokens[pos - 1].line) fail("a comma or new line");
      }
      eat("}"); return { type: "object", entries };
    }
    function lineArgs() {
      const out = [];
      while (peek().type !== "end" && !is("}") && !is(";") && peek().line === tokens[pos - 1]?.line) out.push(expr());
      return out;
    }
    function optionsBlock() {
      eat("{"); const options = [];
      while (!is("}")) {
        if (peek().type === "end") fail("a }");
        if (is("option")) { next(); options.push(expr()); }
        else fail("option");
        if (is(";")) next();
      }
      eat("}"); return options;
    }
    function tabsBlock() {
      eat("{"); const tabs = [];
      while (!is("}")) {
        if (peek().type === "end") fail("a }");
        if (is("tab")) { next(); const label = expr(); tabs.push({ label, body: block() }); }
        else fail("tab");
      }
      eat("}"); return tabs;
    }
    function statement() {
      const node = command();
      const blockTypes = ["if", "while", "repeat", "for", "func", "button", "container", "componentDefine", "modal", "tabs", "dropdown", "onClick", "onInput", "onKey", "delay", "try"];
      if (!blockTypes.includes(node.type)) {
        if (is(";")) next();
        else if (peek().type !== "end" && !is("}") && peek().line === tokens[pos - 1].line) fail("a ; or a new line");
      }
      return node;
    }
    function command() {
      if (is("let") || is("var") || is("state") || is("array")) {
        const word = next().value, name = ident(); eat("=");
        return { type: "let", name, value: expr(), state: word === "state" };
      }
      if (is("object")) {
        next(); const name = ident();
        if (is("=")) { next(); return { type: "let", name, value: expr(), state: false }; }
        if (is("{")) return { type: "let", name, value: objectLiteral(), state: false };
        return { type: "let", name, value: { type: "object", entries: {} }, state: false };
      }
      if (is("set")) { next(); const target = expr(); eat("="); return { type: "assign", target, value: expr() }; }
      if (is("print")) { next(); return { type: "print", value: expr() }; }
      if (is("return")) { next(); return { type: "return", value: expr() }; }
      if (["window", "heading", "text", "background", "title", "image", "input", "icon", "checkbox", "radio"].includes(peek().value) && peek().type === "name") {
        const what = next().value, value = expr(); let name = null;
        if (is("as")) { next(); name = expr(); }
        return { type: "screen", what, value, name };
      }
      if (is("link")) { next(); return { type: "link", label: expr(), url: expr() }; }
      if (is("style")) { next(); return { type: "style", property: expr(), value: expr() }; }
      const styleAliases = { color: "color", size: "font-size", font: "font-family", align: "text-align", round: "border-radius" };
      if (peek().type === "name" && Object.hasOwn(styleAliases, peek().value) && !["=", "("].includes(tokens[pos + 1].value)) {
        const word = next().value; let value = expr();
        if (word === "size" || word === "round") value = { type: "op", op: "+", left: value, right: { type: "value", value: "px" } };
        return { type: "style", property: { type: "value", value: styleAliases[word] }, value };
      }
      if (is("page")) { next(); return { type: "page", name: expr() }; }
      if (is("container")) { next(); return { type: "container", body: block() }; }
      if (is("component")) { next(); const name = expr(); return is("{") ? { type: "componentDefine", name, body: block() } : { type: "componentUse", name }; }
      if (is("modal")) { next(); const name = expr(); return { type: "modal", name, body: block() }; }
      if (is("tabs")) { next(); return { type: "tabs", tabs: tabsBlock() }; }
      if (is("dropdown")) {
        next(); const label = expr(); let name = null;
        if (is("as")) { next(); name = expr(); }
        return { type: "dropdown", label, name, options: optionsBlock() };
      }
      if (is("on")) {
        next();
        if (is("click")) { next(); return { type: "onClick", body: block() }; }
        if (is("input")) { next(); return { type: "onInput", target: expr(), body: block() }; }
        if (is("key")) { next(); return { type: "onKey", key: expr(), body: block() }; }
        fail("click, input, or key");
      }
      if (is("button")) { next(); return { type: "button", label: expr(), body: block() }; }
      if (is("repeat")) { next(); return { type: "repeat", times: expr(), body: block() }; }
      if (is("for")) { next(); const name = ident(); eat("in"); return { type: "for", name, values: expr(), body: block() }; }
      if (is("while")) { next(); return { type: "while", test: expr(), body: block() }; }
      if (is("if")) {
        next(); const node = { type: "if", test: expr(), body: block(), other: [] };
        if (is("else")) { next(); node.other = is("if") ? [statement()] : block(); }
        return node;
      }
      if (is("func") || is("function")) { next(); return { type: "func", name: ident(), params: list(ident), body: block() }; }
      if (is("delay")) { next(); return { type: "delay", time: expr(), body: block() }; }
      if (is("show") || is("hide") || is("toggle")) return { type: "visibility", action: next().value, target: expr() };
      if (is("push")) { next(); return { type: "push", target: expr(), value: expr() }; }
      if (is("remove")) { next(); return { type: "remove", target: expr(), index: expr() }; }
      if (is("try")) { next(); const body = block(); eat("catch"); const name = ident(); return { type: "try", body, name, catcher: block() }; }
      if (is("import")) { next(); return { type: "import", path: expr() }; }
      if (is("header")) { next(); return { type: "native", name: "header", args: lineArgs() }; }
      if (peek().type === "name" && ["json", "storage", "session", "clipboard", "file", "websocket", "url", "auth"].includes(peek().value) && tokens[pos + 1]?.value === ".") {
        const name = dotted(); const args = is("(") ? list(expr) : lineArgs(); return { type: "native", name, args };
      }
      const left = expr();
      if (is("=")) {
        if (!["var", "member", "index"].includes(left.type)) fail("an assignable variable or property before =");
        next(); return { type: "assign", target: left, value: expr() };
      }
      return left;
    }
    function operator(level) {
      if (level === 2 && is("is")) { next(); if (is("not")) { next(); return "!="; } return "=="; }
      if (level === 2 && is("!") && tokens[pos + 1].value === "is") { next(); next(); return "!="; }
      return peek().type !== "str" && levels[level].includes(peek().value) ? next().value : null;
    }
    const levels = [["or"], ["and"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];
    function expr(level = 0) {
      if (level === 2 && (is("not") || is("!"))) { next(); return { type: "not", value: expr(2) }; }
      if (level === levels.length) return postfix();
      let left = expr(level + 1), op;
      while ((op = operator(level))) left = { type: "op", op, left, right: expr(level + 1) };
      return left;
    }
    function postfix() {
      let value = primary();
      while (is(".") || is("[")) {
        if (is(".")) { next(); value = { type: "member", object: value, key: { type: "value", value: ident() } }; }
        else { next(); const index = expr(); eat("]"); value = { type: "index", object: value, key: index }; }
      }
      if (is("(")) {
        const args = list(expr);
        const isRandom = value.type === "member" && value.object.type === "var" && value.object.name === "math" && value.key.value === "random";
        if (isRandom && args.length === 1 && args[0].type === "op" && args[0].op === "-") args[0] = { type: "range", min: args[0].left, max: args[0].right };
        value = { type: "call", callee: value, args };
      }
      return value;
    }
    function primary() {
      if (is("await")) { next(); return { type: "await", value: postfix() }; }
      if (is("ask")) { next(); const prompt = is("(") ? list(expr)[0] : expr(); return { type: "ask", prompt }; }
      const token = peek();
      if (token.type === "num" || token.type === "str") { next(); return { type: "value", value: token.value }; }
      if (is("[")) {
        next(); const items = [];
        while (!is("]")) { items.push(expr()); if (!is("]")) eat(","); }
        eat("]"); return { type: "array", items };
      }
      if (is("{")) return objectLiteral();
      if (is("(")) { next(); const value = expr(); eat(")"); return value; }
      if (token.type !== "name") fail("a value");
      return { type: "var", name: ident() };
    }
    const program = [];
    while (peek().type !== "end") program.push(statement());
    return program;
  }

  const same = (a, b) => typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b;
  const ops = {
    "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b,
    "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b,
    "==": same, "!=": (a, b) => !same(a, b), and: (a, b) => Boolean(a && b), or: (a, b) => Boolean(a || b)
  };
  class Return { constructor(value) { this.value = value; } }

  async function execute(source, host, session) {
    const buttons = [], inputHandlers = new Map(), keyHandlers = [], imported = new Set(), stateNames = new Set();
    let last = -1;
    const root = session?.scope || Object.create(null);
    const headers = Object.create(null), components = Object.create(null);
    const find = (scope, name) => {
      if (scope == null || !(name in Object(scope))) throw new Error('"' + name + '" is not defined');
      while (!Object.hasOwn(scope, name)) scope = Object.getPrototypeOf(scope);
      return scope;
    };
    async function assign(target, value, scope) {
      const result = await run(value, scope);
      if (target.type === "var") {
        find(scope, target.name)[target.name] = result;
        if (stateNames.has(target.name)) host.updateState?.(target.name, result);
        return result;
      }
      const object = await run(target.object, scope), key = await run(target.key, scope);
      if (object == null) throw new Error("Cannot assign a property on an empty value.");
      object[key] = result; return result;
    }
    async function request(url, options = {}) {
      const config = { ...options, headers: { ...headers, ...(options.headers || {}) } };
      if (typeof host.request === "function") return host.request(String(url), config);
      if (typeof global.fetch !== "function") throw new Error("HTTP requests are unavailable in this environment.");
      return global.fetch(String(url), config);
    }
    async function builtin(name, args, scope) {
      const values = [];
      for (const arg of args) values.push(await run(arg, scope));
      switch (name) {
        case "ai": if (values.length !== 1) throw new Error("ai() expects exactly one prompt."); if (typeof host.ai !== "function") throw new Error("AI is unavailable in this Spark environment."); return await host.ai(String(values[0]));
        case "alert": if (values.length !== 1) throw new Error("alert() expects exactly one message."); if (typeof host.alert !== "function") throw new Error("Alerts are unavailable in this Spark environment."); return await host.alert(String(values[0] ?? ""));
        case "confirm": if (values.length !== 1) throw new Error("confirm() expects exactly one message."); if (typeof host.confirm !== "function") throw new Error("Confirm dialogs are unavailable in this Spark environment."); return Boolean(await host.confirm(String(values[0] ?? "")));
        case "focus": case "enable": case "disable":
          if (values.length !== 1) throw new Error(name + "() expects exactly one element ID or selector.");
          if (typeof host[name] !== "function") throw new Error(name + "() is unavailable in this Spark environment.");
          return await host[name](String(values[0]));
        case "navigate":
          if (values.length !== 1) throw new Error("navigate() expects exactly one URL or path.");
          if (typeof host.navigate !== "function") throw new Error("navigate() is unavailable in this Spark environment.");
          return await host.navigate(String(values[0]));
        case "reload": case "back": case "forward":
          if (values.length !== 0) throw new Error(name + "() does not take arguments.");
          if (typeof host[name] !== "function") throw new Error(name + "() is unavailable in this Spark environment.");
          return await host[name]();
        case "length": {
          if (values.length !== 1) throw new Error("length() expects exactly one string or array.");
          if (typeof values[0] !== "string" && !Array.isArray(values[0])) throw new Error("length() needs a string or array.");
          return values[0].length;
        }
        case "split": {
          if (values.length !== 2) throw new Error('split() expects text and a separator.');
          return String(values[0] ?? "").split(String(values[1] ?? ""));
        }
        case "math.round": case "math.floor": {
          if (values.length !== 1) throw new Error(name + "() expects exactly one number.");
          const number = Number(values[0]);
          if (!Number.isFinite(number)) throw new Error(name + "() needs a finite number.");
          return name === "math.round" ? Math.round(number) : Math.floor(number);
        }
        case "math.random": {
          if (values.length !== 1 || !Array.isArray(values[0]) || values[0].length !== 2) throw new Error("Use math.random(min-max), for example math.random(1-10).");
          const first = Number(values[0][0]), second = Number(values[0][1]);
          if (!Number.isSafeInteger(first) || !Number.isSafeInteger(second)) throw new Error("math.random() needs whole-number range limits.");
          const min = Math.min(first, second), max = Math.max(first, second);
          return Math.floor(Math.random() * (max - min + 1)) + min;
        }
        case "json.parse": return JSON.parse(String(values[0] ?? ""));
        case "json.stringify": return JSON.stringify(values[0], null, values[1] ?? 0);
        case "storage.set": if (host.storage) return await host.storage("set", "local", String(values[0]), values[1]); global.localStorage.setItem(String(values[0]), JSON.stringify(values[1])); return values[1];
        case "storage.get": if (host.storage) return await host.storage("get", "local", String(values[0])); { const raw = global.localStorage.getItem(String(values[0])); return raw === null ? null : JSON.parse(raw); }
        case "storage.remove": if (host.storage) return await host.storage("remove", "local", String(values[0])); global.localStorage.removeItem(String(values[0])); return;
        case "session.set": if (host.storage) return await host.storage("set", "session", String(values[0]), values[1]); global.sessionStorage.setItem(String(values[0]), JSON.stringify(values[1])); return values[1];
        case "session.get": if (host.storage) return await host.storage("get", "session", String(values[0])); { const raw = global.sessionStorage.getItem(String(values[0])); return raw === null ? null : JSON.parse(raw); }
        case "session.remove": if (host.storage) return await host.storage("remove", "session", String(values[0])); global.sessionStorage.removeItem(String(values[0])); return;
        case "clipboard.copy": if (host.clipboard) return await host.clipboard(String(values[0] ?? "")); if (global.navigator?.clipboard) return global.navigator.clipboard.writeText(String(values[0] ?? "")); throw new Error("Clipboard access is unavailable. Use HTTPS or a supported browser.");
        case "url.get": return new global.URL(global.location.href).searchParams.get(String(values[0]));
        case "file.read": if (host.readFile) return await host.readFile(); throw new Error("File reading is unavailable in this environment.");
        case "file.write": if (host.writeFile) return await host.writeFile(String(values[0]), String(values[1] ?? "")); throw new Error("File exporting is unavailable in this environment.");
        case "header": if (values.length < 2) throw new Error("header() expects a name and value."); headers[String(values[0])] = String(values[1]); return headers[String(values[0])];
        case "fetch": {
          const response = await request(values[0], values[1] || {}), body = await response.text();
          if (!response.ok) throw new Error("Request failed (" + response.status + "): " + body.slice(0, 300));
          try { return JSON.parse(body); } catch { return body; }
        }
        case "get": {
          const response = await request(values[0], { method: "GET" }), body = await response.text();
          if (!response.ok) throw new Error("GET failed (" + response.status + "): " + body.slice(0, 300));
          try { return JSON.parse(body); } catch { return body; }
        }
        case "post": {
          const response = await request(values[0], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values[1] ?? {}) }), body = await response.text();
          if (!response.ok) throw new Error("POST failed (" + response.status + "): " + body.slice(0, 300));
          try { return JSON.parse(body); } catch { return body; }
        }
        case "auth.login": return await builtin("post", [{ type: "value", value: "/api/login" }, { type: "object", entries: { email: { type: "value", value: values[0] }, password: { type: "value", value: values[1] } } }], scope);
        case "auth.signup": return await builtin("post", [{ type: "value", value: "/api/signup" }, { type: "object", entries: { username: { type: "value", value: values[0] }, email: { type: "value", value: values[1] }, password: { type: "value", value: values[2] } } }], scope);
        case "auth.logout": { const response = await request("/api/logout", { method: "POST" }); if (!response.ok) throw new Error("Logout failed (" + response.status + ")."); return await response.json(); }
        case "auth.me": { const response = await request("/api/me"); if (!response.ok) throw new Error("No authenticated user."); return await response.json(); }
        case "websocket.connect": if (typeof global.WebSocket !== "function") throw new Error("WebSockets are unavailable."); return new global.WebSocket(String(values[0]));
        default: throw new Error('Unknown Spark command "' + name + '".');
      }
    }
    async function run(node, scope) {
      if (host.shouldStop?.()) throw new Error("Execution stopped.");
      if (Array.isArray(node)) { for (const item of node) await run(item, scope); return; }
      switch (node.type) {
        case "value": return node.value;
        case "range": return [await run(node.min, scope), await run(node.max, scope)];
        case "array": { const values = []; for (const item of node.items) values.push(await run(item, scope)); return values; }
        case "object": { const value = {}; for (const key of Object.keys(node.entries)) value[key] = await run(node.entries[key], scope); return value; }
        case "var": return find(scope, node.name)[node.name];
        case "member": { const object = await run(node.object, scope); if (object == null) throw new Error("Cannot read a property from an empty value."); return object[await run(node.key, scope)]; }
        case "index": { const object = await run(node.object, scope); if (object == null) throw new Error("Cannot read an item from an empty value."); return object[await run(node.key, scope)]; }
        case "let": { const value = await run(node.value, scope); scope[node.name] = value; if (node.state) stateNames.add(node.name); return value; }
        case "assign": return await assign(node.target, node.value, scope);
        case "print": host.print(String(await run(node.value, scope))); return;
        case "screen": {
          const value = await run(node.value, scope), id = buttons.length, name = node.name ? String(await run(node.name, scope)) : null;
          const bind = node.value.type === "var" && stateNames.has(node.value.name) ? node.value.name : null;
          host.draw({ what: node.what, value: String(value ?? ""), id, name, bind }); last = id; buttons.push({ body: [], scope }); return;
        }
        case "link": { const id = buttons.length; host.draw({ what: "link", value: String(await run(node.label, scope)), url: String(await run(node.url, scope)), id }); last = id; buttons.push({ body: [], scope }); return; }
        case "style": host.draw({ what: "style", property: String(await run(node.property, scope)), value: String(await run(node.value, scope)) }); return;
        case "page": host.draw({ what: "page", value: String(await run(node.name, scope)) }); return;
        case "container": host.draw({ what: "container", action: "start" }); await run(node.body, scope); host.draw({ what: "container", action: "end" }); return;
        case "componentDefine": components[String(await run(node.name, scope))] = node.body; return;
        case "componentUse": { const name = String(await run(node.name, scope)); if (!components[name]) throw new Error('Component "' + name + '" has not been defined.'); host.draw({ what: "component", action: "start", value: name }); await run(components[name], scope); host.draw({ what: "component", action: "end" }); return; }
        case "modal": host.draw({ what: "modal", action: "start", value: String(await run(node.name, scope)) }); await run(node.body, scope); host.draw({ what: "modal", action: "end" }); return;
        case "tabs":
          host.draw({ what: "tabs", action: "start" });
          for (const tab of node.tabs) { host.draw({ what: "tab", action: "start", value: String(await run(tab.label, scope)) }); await run(tab.body, scope); host.draw({ what: "tab", action: "end" }); }
          host.draw({ what: "tabs", action: "end" }); return;
        case "dropdown": {
          const id = buttons.length, label = String(await run(node.label, scope)), name = node.name ? String(await run(node.name, scope)) : null, options = [];
          for (const option of node.options) options.push(String(await run(option, scope)));
          host.draw({ what: "dropdown", value: label, options, id, name }); last = id; buttons.push({ body: [], scope }); return;
        }
        case "button": { const id = buttons.length; host.draw({ what: "button", value: String(await run(node.label, scope)), id }); last = id; buttons.push({ body: node.body, scope }); return; }
        case "onClick": if (last < 0) throw new Error("on click must come after an element"); buttons[last] = { body: node.body, scope }; return;
        case "onInput": { const target = String(await run(node.target, scope)); inputHandlers.set(target, { body: node.body, scope }); return; }
        case "onKey": keyHandlers.push({ key: String(await run(node.key, scope)), body: node.body, scope }); return;
        case "visibility": host.draw({ what: "visibility", action: node.action, value: String(await run(node.target, scope)) }); return;
        case "not": return !await run(node.value, scope);
        case "op": { const a = await run(node.left, scope); if (node.op === "and" && !a) return false; if (node.op === "or" && a) return true; return ops[node.op](a, await run(node.right, scope)); }
        case "ask": return scope.answer = await host.ask(String(await run(node.prompt, scope)));
        case "repeat": { const count = Number(await run(node.times, scope)); if (!Number.isFinite(count) || count < 0 || count > 100000) throw new Error("repeat needs a number between 0 and 100000."); for (let i = 0; i < count; i++) await run(node.body, scope); return; }
        case "for": {
          const values = await run(node.values, scope), items = Array.isArray(values) || typeof values === "string" ? values : values && typeof values === "object" ? Object.entries(values) : [];
          let count = 0; for (const item of items) { if (++count > 100000) throw new Error("Loop stopped: too many repetitions."); const local = Object.create(scope); local[node.name] = item; await run(node.body, local); } return;
        }
        case "while": { let guard = 0; while (await run(node.test, scope)) { if (++guard > 100000) throw new Error("Loop stopped: too many repetitions."); await run(node.body, scope); } return; }
        case "delay": { const time = Number(await run(node.time, scope)); if (!Number.isFinite(time) || time < 0 || time > 300000) throw new Error("delay needs a number from 0 to 300000 milliseconds."); await new Promise(resolve => setTimeout(resolve, time)); await run(node.body, scope); return; }
        case "push": { const target = await run(node.target, scope); if (!Array.isArray(target)) throw new Error("push needs an array."); target.push(await run(node.value, scope)); return target.length; }
        case "remove": { const target = await run(node.target, scope), index = Number(await run(node.index, scope)); if (!Array.isArray(target)) throw new Error("remove needs an array."); if (!Number.isInteger(index)) throw new Error("remove needs an integer index."); return target.splice(index, 1)[0]; }
        case "try":
          try { await run(node.body, scope); }
          catch (error) { if (error instanceof Return) throw error; const local = Object.create(scope); local[node.name] = error?.message || String(error); await run(node.catcher, local); }
          return;
        case "import": {
          const path = String(await run(node.path, scope)); if (imported.has(path)) return; imported.add(path);
          if (typeof host.importSource !== "function") throw new Error("Imports are unavailable in this environment.");
          const importedSource = await host.importSource(path);
          if (typeof importedSource !== "string") throw new Error('Could not import "' + path + '".');
          await run(parse(lex(importedSource)), scope); return;
        }
        case "await": return await run(node.value, scope);
        case "native": return await builtin(node.name, node.args, scope);
        case "call": {
          const args = node.args;
          if (node.callee.type === "var") {
            const name = node.callee.name;
            if (["ai", "alert", "confirm", "focus", "enable", "disable", "navigate", "reload", "back", "forward", "length", "split", "math.round", "math.floor", "math.random", "json.parse", "json.stringify", "storage.set", "storage.get", "storage.remove", "session.set", "session.get", "session.remove", "clipboard.copy", "url.get", "file.read", "file.write", "header", "fetch", "get", "post", "auth.login", "auth.signup", "auth.logout", "auth.me", "websocket.connect"].includes(name)) return await builtin(name, args, scope);
            const fn = find(scope, name)[name]; if (fn?.type !== "func") throw new Error('"' + name + '" is not a function');
            const local = Object.create(fn.scope); for (let i = 0; i < fn.params.length; i++) local[fn.params[i]] = await run(args[i] ?? { type: "value", value: 0 }, scope);
            try { await run(fn.body, local); } catch (error) { if (error instanceof Return) return error.value; throw error; } return 0;
          }
          if (node.callee.type === "member") {
            const path = []; let current = node.callee;
            while (current.type === "member") { path.unshift(await run(current.key, scope)); current = current.object; }
            if (current.type === "var") {
              const name = current.name + "." + path.join(".");
              if (["math.round", "math.floor", "math.random", "json.parse", "json.stringify", "storage.set", "storage.get", "storage.remove", "session.set", "session.get", "session.remove", "clipboard.copy", "url.get", "file.read", "file.write", "header", "auth.login", "auth.signup", "auth.logout", "auth.me", "websocket.connect"].includes(name)) return await builtin(name, args, scope);
            }
            const receiver = await run(node.callee.object, scope), method = await run(node.callee.key, scope);
            if (receiver == null || typeof receiver[method] !== "function") throw new Error("That value does not have a callable method.");
            const values = []; for (const arg of args) values.push(await run(arg, scope));
            return await receiver[method].apply(receiver, values);
          }
          throw new Error("That value cannot be called.");
        }
        case "if": await run(await run(node.test, scope) ? node.body : node.other, scope); return;
        case "func": scope[node.name] = { ...node, scope }; return;
        case "return": throw new Return(await run(node.value, scope));
      }
    }
    await run(parse(lex(source)), root);
    return {
      runClick: async id => { const button = buttons[id]; if (button) await run(button.body, button.scope); },
      runInput: async (name, value) => { const handler = inputHandlers.get(name); if (!handler) return; handler.scope[name] = value; await run(handler.body, handler.scope); },
      runKey: async key => { for (const handler of keyHandlers) if (handler.key === key) await run(handler.body, handler.scope); },
      buttonCount: buttons.length, scope: root
    };
  }
  global.SparkCore = { lex, parse, execute, createSession: () => ({ scope: Object.create(null) }) };
})(window);
