// Sample voice notes. The first group runs in demo-story order; `fresh` starts a new order first.
export const SAMPLES = [
  { group: 'Demo story (in order)', items: [
    { label: '1 · Order in Hinglish', text: 'Bhai, laal wala sabun 5 carton, Surf ke 2 bade packet, aur tel ke 10 dabbe bhej dena', fresh: true },
    { label: '2 · Local name', text: 'Gulabi tikki 3 packet aur Parle G 2 carton', fresh: true },
    { label: '3 · Out of stock', text: 'Tide 10 packet bhej do', fresh: true },
    { label: '4 · Ask balance + pay', text: 'Mera balance kitna hai?' },
    { label: '5 · Same as last time', text: 'Pichli baar jaisa bhej do', fresh: true },
  ] },
  { group: 'தமிழ் Tamil (choose Murugan Stores)', items: [
    { label: 'Tanglish order', text: 'Anna, sivappu soappu anju petti, Surf periya rendu packet, Fortune ennai pathu dabba anuppunga', fresh: true },
    { label: 'Tamil script', text: 'லைஃப்பாய் மூணு பெட்டி மற்றும் டாடா உப்பு ரெண்டு பெட்டி அனுப்புங்க', fresh: true },
    { label: 'Scheme (10+1)', text: 'Lifebuoy pathu petti anuppunga', fresh: true },
    { label: 'Balance', text: 'En baaki evvalavu?' },
    { label: 'Order status', text: 'En order enga?' },
  ] },
  { group: 'More checks', items: [
    { label: 'Scheme offer', text: 'Lifebuoy 9 carton bhej do', fresh: true },
    { label: 'Unusual quantity', text: 'Lifebuoy 50 carton bhej do', fresh: true },
    { label: 'Noisy note', text: 'Lifebuoy 5 carton, [shor] 3 packet, Maagi 2 carton', fresh: true },
    { label: 'Partial stock', text: 'Saffola 30 carton bhej do', fresh: true },
    { label: 'Order status', text: 'Mera order kahan hai?' },
    { label: 'My orders', text: 'Mere orders dikhao' },
    { label: 'Change order', text: 'Order badalna hai' },
    { label: 'Cancel order', text: 'Order cancel karo' },
    { label: 'Talk to distributor', text: 'Mujhe distributor se baat karni hai' },
  ] },
]
