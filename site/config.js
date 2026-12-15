// Website settings. Change a value here and the pages pick it up. No rebuild is needed.
window.OFFLINE_MAPS = {
  // Public link to the Windows installer. While this is empty, the download buttons say the link is coming.
  windowsDownloadUrl: 'https://github.com/JTGVentures/GoSeek-USA-Maps/releases/download/v0.3.11/GoSeek-Offline-Maps-Setup-0.3.11.exe',
  version: '0.3.11',

  // The GoSeek GPS receiver. The shop page and checkout stay in "coming soon" mode until all three are set.
  receiverForSale: false,      // true when the receiver can be bought and shipped
  receiverPrice: '',           // price of one receiver in US dollars, for example '49.00'
  receiverCheckoutUrl: '',     // link to the hosted payment page, for example a Stripe Payment Link or a Shopify checkout link
  receiverNote: '',            // optional line under the Add to cart button, for example 'Ships in 3 to 5 business days.'
};
