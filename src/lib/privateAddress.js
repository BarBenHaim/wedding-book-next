// The owner's one link (/manage/<token>, and /arrange/<token>, which its blessings page opens) is a key
// to the book. No outside service may be told such an address, as the page or as the referrer.
// next.config also sends these pages with a Referrer-Policy that keeps the path to ourselves.

// /admin too: its messages to an owner are ready to send with the link inside.
// /numa/open too: the screen that opens a book shows its link.
const KEY_PATH = '^\\/(manage|arrange|admin|numa\\/open)(\\/|$)'

// Clarity's own loader, behind that check. It runs in the browser before anything of Clarity's is loaded.
// Moving inside the app from a page that already has it must be a full page load (openPath below, StartWizard).
export const clarityScript = id => `(function(w,d){
    var key=/${KEY_PATH}/,from=d.referrer||"",home=w.location.origin;
    if(key.test(w.location.pathname)||(from.indexOf(home+"/")===0&&key.test(from.slice(home.length))))return;
    (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
    })(w,d,"clarity","script","${id}");
})(window,document);`

// To another page of ours: a full page load when it is one of those above, so that a recording that is already
// running ends here. Every way into the admin goes through this.
export function openPath(router, path, { replace = false } = {}) {
    if (new RegExp(KEY_PATH).test(String(path).split(/[?#]/)[0])) window.location[replace ? 'replace' : 'assign'](path)
    else router[replace ? 'replace' : 'push'](path)
}

// Was Clarity loaded in this document? On such a page never, unless the browser's own Back or Forward led to it.
export const claritySeesThisPage = document => Boolean(document.querySelector('script[src*="clarity.ms"]'))

export const withoutKey = address => String(address || '').replace(/(\/(?:manage|arrange))\/.*$/s, '$1')
