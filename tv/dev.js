// Dev build only: runs the bundle dev.mjs pushed over DevTools, else the installed one.
var code = localStorage.getItem("zb_dev");
if (code) (0, eval)(code);
else document.write('<script src="main.js"><\/script>');
