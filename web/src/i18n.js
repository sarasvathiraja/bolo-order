// Retailer-facing labels in each language. Bot replies themselves are translated on the server.
export const LANGS = [['hinglish', 'Hinglish'], ['hi', 'हिंदी'], ['ta', 'தமிழ்']]
export const SPEECH = { hinglish: 'hi-IN', hi: 'hi-IN', ta: 'ta-IN' }

export const UI = {
  hinglish: {
    total: 'Total', check: 'Does this order look right?', credit: 'Credit used', creditTip: 'Includes orders not yet billed', avail: 'Available', pay: 'Pay', testMode: 'Test mode',
    dues: 'Dues', unbilled: 'Unbilled', demoNote: 'Demo UPI: no real money moves', replies: 'Replies by Bolo Order', sample: 'Try a sample', order: 'Order', items: 'items', item: 'item', delivery: 'Delivery',
    payHint: 'Opens GPay, PhonePe or Paytm on the phone. On a laptop, scan the code.', demoUpi: ' Sample UPI ID: no money can move.',
    hello: 'Namaste! Apna order boliye. Mic dabakar rakhiye, ya sample voice note chuniye.',
    hold: 'Hold to speak', listening: 'Bol rahe hain… chhodkar bhejein, bahar khiskakar cancel', type: 'Ya yahan likhiye', thinking: 'Samajh raha hoon…',
  },
  hi: {
    total: 'कुल', check: 'क्या यह ऑर्डर सही है?', credit: 'क्रेडिट इस्तेमाल', creditTip: 'बिना बिल वाले ऑर्डर सहित', avail: 'उपलब्ध', pay: 'भुगतान करें', testMode: 'टेस्ट मोड',
    dues: 'बकाया', unbilled: 'बिना बिल', demoNote: 'डेमो UPI: असली पैसे नहीं जाते', replies: 'Bolo Order के जवाब', sample: 'सैंपल आज़माएँ', order: 'ऑर्डर', items: 'आइटम', item: 'आइटम', delivery: 'डिलीवरी',
    payHint: 'फ़ोन पर GPay, PhonePe या Paytm खुलेगा। लैपटॉप पर कोड स्कैन करें।', demoUpi: ' सैंपल UPI ID: इससे पैसे नहीं जा सकते।',
    hello: 'नमस्ते! अपना ऑर्डर बोलिए। माइक दबाकर रखिए, या सैंपल वॉइस नोट चुनिए।',
    hold: 'दबाकर बोलिए', listening: 'सुन रहे हैं… छोड़कर भेजें, बाहर खिसकाकर कैंसल', type: 'या यहाँ लिखिए', thinking: 'समझ रहा हूँ…',
  },
  ta: {
    total: 'மொத்தம்', check: 'இந்த ஆர்டர் சரியா?', credit: 'பயன்படுத்திய கிரெடிட்', creditTip: 'பில் ஆகாத ஆர்டர்கள் உட்பட', avail: 'கிடைப்பது', pay: 'செலுத்துங்கள்', testMode: 'சோதனை முறை',
    dues: 'நிலுவை', unbilled: 'பில் ஆகாதவை', demoNote: 'டெமோ UPI: உண்மையான பணம் செல்லாது', replies: 'Bolo Order பதில்கள்', sample: 'மாதிரி முயற்சி', order: 'ஆர்டர்', items: 'பொருட்கள்', item: 'பொருள்', delivery: 'டெலிவரி',
    payHint: 'போனில் GPay, PhonePe அல்லது Paytm திறக்கும். லேப்டாப்பில் குறியீட்டை ஸ்கேன் செய்யுங்கள்.', demoUpi: ' மாதிரி UPI ID: பணம் செல்லாது.',
    hello: 'வணக்கம்! உங்கள் ஆர்டரைச் சொல்லுங்கள். மைக்கை அழுத்திப் பிடியுங்கள், அல்லது மாதிரி குரல் செய்தியைத் தேர்ந்தெடுங்கள்.',
    hold: 'அழுத்திப் பேசுங்கள்', listening: 'கேட்கிறோம்… விட்டால் அனுப்பும், வெளியே இழுத்தால் ரத்து', type: 'அல்லது இங்கே எழுதுங்கள்', thinking: 'புரிந்துகொள்கிறோம்…',
  },
}

const UNITS = {
  hinglish: { carton: 'ctn', packet: 'pkt', darjan: 'dz' },  // short, consistent units on the read-back card
  ta: { carton: 'கார்டன்', packet: 'பாக்கெட்', peti: 'பெட்டி', dabba: 'டப்பா', darjan: 'டஜன்', pc: 'பீஸ்' },
  hi: { carton: 'कार्टन', packet: 'पैकेट', peti: 'पेटी', dabba: 'डब्बा', darjan: 'दर्जन', pc: 'पीस' },
}
// The language a piece of text is in, as an HTML lang tag, so screen readers pronounce it right.
// Hinglish is Hindi written in Latin letters.
export const langTag = (text, lang) =>
  /[\u0B80-\u0BFF]/.test(text || '') ? 'ta' : /[\u0900-\u097F]/.test(text || '') ? 'hi' : lang === 'ta' ? 'ta-Latn' : 'hi-Latn'

// The tag for labels written in the chosen reply language (units, totals).
export const uiLang = (lang) => (lang === 'ta' ? 'ta' : lang === 'hi' ? 'hi' : 'hi-Latn')

export const ui = (lang) => UI[lang] || UI.hinglish
export const unit = (u, lang) => UNITS[lang]?.[u] || u
