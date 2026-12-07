// Entry for hosts that load the app with require() (e.g. LiteSpeed lsnode):
// the real server is an ES module with top-level await, so load it with import().
import('./server/index.js').catch((err) => { console.error(err); process.exit(1); });
