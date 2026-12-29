// Route even target="_blank" taps through the current view's Android
// navigation handler, preserving the user gesture and the original URL.
document.addEventListener('click', event => {
    const link = event.target.closest('a[href][target]');
    if (link && (link.protocol === 'https:' || link.protocol === 'http:')) {
        link.target = '_self';
    }
}, true);
