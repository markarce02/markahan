// The two addresses this app talks to. Neither value is a secret.
export const CONFIG = {
  // markAhan+'s public address for its phone apps (the same one the markAhan+ Offline page uses).
  portal: 'https://script.google.com/macros/s/AKfycbweahYsIvit0rDlPFZePNv_2jW5xPidybCkIZ19ji_W0nEDHAJtUq-Hm3-DUtiCcjmi/exec',
  // Where teachers log in with their username and password.
  portalPage: 'https://bit.ly/ncshsportal',
  // Google "Web application" client ID, so teachers can save papers to their own Drive. See README.md.
  googleClientId: '462946842598-sbb9c2ae87rgg1m6eqcej28q6m4eerv4.apps.googleusercontent.com',
  // The reader's large files may sit in these folders of the GitHub repository. Keep the folders unless the files are moved into scan/.
  readerFolders: ['../Upload 1/scan/', '../Upload 2/scan/', '../Upload 3/scan/', '../Upload 4/scan/', '../Upload 5/scan/'],
};
