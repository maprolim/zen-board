// Web service probe: reports what the service runtime has and shows a banner on request.
var state = { started: Date.now(), webapis: typeof webapis, post: typeof webapis !== "undefined" ? typeof webapis.postPlainNotification : "-", tizen: typeof tizen, node: typeof process !== "undefined" ? process.version : "-", log: [] };
function log(s) { state.log.push(s); }
function start() {
  try {
    var http = require("http");
    http.createServer(function (req, res) {
      var m = /^\/notify\?t=([^&]*)&m=([^&]*)/.exec(req.url);
      if (m) { try { webapis.postPlainNotification(decodeURIComponent(m[1]), decodeURIComponent(m[2]), 10); log("posted"); } catch (e) { log("post ERR " + e); } }
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(state));
    }).listen(8099);
    log("listening 8099");
  } catch (e) { log("http ERR " + e); }
}
module.exports.onStart = function () { start(); };
module.exports.onRequest = function () {};
module.exports.onStop = function () {};
if (typeof module.exports.onStart !== "function") start();
