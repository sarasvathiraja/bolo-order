"""Languages: Hinglish (default), हिंदी (Devanagari) and தமிழ் (Tamil).

Input: Tamil script and Tanglish (Tamil typed in English letters) are mapped word by word onto the
Hinglish words the rules engine already knows ("pathu petti sivappu soappu" -> "das petti laal sabun").
Brand names stay in English letters, so catalogue matching is unchanged.

Output: the bot's replies are written once in Hinglish and translated here by sentence templates.
Numbers, order IDs, rupee amounts and brand names pass through untouched.
"""
import re

from . import seed

LANGS = {"hinglish": "Hinglish", "hi": "हिंदी", "ta": "தமிழ்"}
SPEECH_CODE = {"hinglish": "hi-IN", "hi": "hi-IN", "ta": "ta-IN"}

# ---------- input: Tamil / Tanglish words -> Hinglish words ----------
_IN = {
    # numbers
    "onnu": "ek", "oru": "ek", "ondu": "ek", "el": "l", "ஒன்று": "ek", "ஒரு": "ek", "ஒண்ணு": "ek",
    "innum": "extra", "innu": "extra", "kooduthala": "extra", "kooduthal": "extra", "இன்னும்": "extra",
    "kammi": "kam", "korachu": "kam", "kuraichu": "kam", "koraiyunga": "kam", "kuraiyunga": "kam", "குறைச்சு": "kam", "கம்மி": "kam",
    "rendu": "do", "irandu": "do", "இரண்டு": "do", "ரெண்டு": "do",
    "moonu": "teen", "munu": "teen", "moondru": "teen", "மூன்று": "teen", "மூணு": "teen",
    "naalu": "char", "nalu": "char", "நான்கு": "char", "நாலு": "char",
    "anju": "paanch", "aindhu": "paanch", "ஐந்து": "paanch", "அஞ்சு": "paanch",
    "aaru": "chhe", "ஆறு": "chhe", "ezhu": "saat", "elu": "saat", "ஏழு": "saat",
    "ettu": "aath", "எட்டு": "aath", "onbadhu": "nau", "ombodhu": "nau", "ஒன்பது": "nau",
    "irubadhu": "bees", "irubathu": "bees", "littaru": "litre", "act": "active",
    "noottri": "sau", "nootru": "sau", "noothi": "sau", "nooththi": "sau", "cartoon": "carton", "soapum": "sabun", "sopum": "sabun",
    "thaan": "", "podhum": "",
    "ondru": "ek", "nooru": "sau", "noorai": "sau", "nootri": "sau", "noottru": "sau", "irunooru": "dosau", "munnooru": "teensau",
    "naanooru": "charsau", "naanuru": "charsau", "ainooru": "paanchsau", "ainnooru": "paanchsau", "ainuru": "paanchsau",
    "aayiram": "hazaar", "ayiram": "hazaar", "இருநூறு": "dosau", "ஐநூறு": "paanchsau", "ஆயிரம்": "hazaar",
    "littar": "litre", "littarai": "litre", "litaru": "litre", "litter": "litre", "liter": "litre",
    "லிமிட்டுக்குள்": "limit", "limitkkul": "limit", "limitukkul": "limit", "லிமிட்": "limit",
    "innoru": "extra", "kurainga": "kam", "kuraingal": "kam", "kuraiyungal": "kam", "kuraikkavum": "kam",
    "neekkungal": "hata do", "neekkidunga": "hata do", "eduthudungal": "hata do", "neekkavum": "hata do",
    "pathu": "das", "patthu": "das", "பத்து": "das", "pannendu": "barah", "பன்னிரண்டு": "barah",
    "padhinanju": "pandrah", "irupathu": "bees", "iruvadhu": "bees", "பதினைந்து": "pandrah", "iruvathu": "bees", "இருபது": "bees",
    "aimbathu": "pachas", "aimbadhu": "pachas", "aimpathu": "pachas", "ambadhu": "pachas", "ஐம்பது": "pachas",
    "muppadhu": "tees", "muppathu": "tees", "முப்பது": "tees",
    "naarpadhu": "chalis", "narpathu": "chalis", "நாற்பது": "chalis", "நூறு": "sau",
    "லிட்டர்": "litre", "lit": "litre",
    # units and sizes
    "பெட்டி": "petti", "கார்டன்": "carton", "பாக்கெட்": "packet", "paaket": "packet", "டப்பா": "dabba",
    "டஜன்": "dozen", "பீஸ்": "piece", "கிலோ": "kilo", "பாட்டில்": "bottle",
    "periya": "bada", "periyadhu": "bada", "பெரிய": "bada", "chinna": "chhota", "சின்ன": "chhota", "சிறிய": "chhota",
    # yes / no / change / remove / cancel / send
    "aama": "haan", "aamaa": "haan", "aamaam": "haan", "amaam": "haan", "aamaan": "haan",
    "amam": "haan", "aamam": "haan", "sari": "haan", "seri": "haan", "podunga": "haan",
    "ஆமாம்": "haan", "ஆமா": "haan", "சரி": "haan",
    "venda": "nahi", "vendam": "nahi", "vendaam": "nahi", "venaam": "nahi", "illa": "nahi", "illai": "nahi",
    "வேண்டாம்": "nahi", "வேணாம்": "nahi", "இல்லை": "nahi", "இல்ல": "nahi",
    "maathu": "badlo", "மாற்று": "badlo", "மாத்து": "badlo",
    "maathunga": "badal do", "மாற்றுங்கள்": "badal do", "மாத்துங்க": "badal do",
    "neekkunga": "hata do", "neekku": "hata do", "eduthudunga": "hata do", "நீக்குங்கள்": "hata do", "நீக்கு": "hata do",
    "rathu": "cancel", "radhu": "cancel", "ரத்து": "cancel", "thappu": "galat", "thapu": "galat", "தப்பு": "galat",
    # which item: "the second one"
    "mudhal": "pehla", "modhal": "pehla", "mudhalavadhu": "pehla", "முதல்": "pehla", "முதலாவது": "pehla",
    "irandavadhu": "doosra", "irandavathu": "doosra", "rendavadhu": "doosra", "rendavathu": "doosra", "இரண்டாவது": "doosra",
    "moonavadhu": "teesra", "moonavathu": "teesra", "moondravadhu": "teesra", "மூன்றாவது": "teesra",
    "maathanum": "badalna", "மாத்தணும்": "badalna", "மாற்றணும்": "badalna",
    "anuppunga": "bhej do", "anupunga": "bhej do", "anuppu": "bhej do", "அனுப்புங்க": "bhej do",
    "அனுப்புங்கள்": "bhej do", "அனுப்பு": "bhej do", "அனுப்புங்கோ": "bhej do",
    "venum": "chahiye", "vennum": "chahiye", "venam": "chahiye", "vendum": "chahiye", "kudunga": "dena", "kodunga": "dena",
    "வேணும்": "chahiye", "வேண்டும்": "chahiye", "குடுங்க": "dena", "கொடுங்க": "dena",
    # products and categories (Hinglish words the catalogue already knows)
    "sivappu": "laal", "சிவப்பு": "laal", "soappu": "sabun", "sopu": "sabun", "சோப்பு": "sabun",
    "ennai": "tel", "ennei": "tel", "எண்ணெய்": "tel", "uppu": "namak", "உப்பு": "namak",
    "sakkarai": "cheeni", "seeni": "cheeni", "சர்க்கரை": "cheeni", "vennai": "makhan", "வெண்ணெய்": "makhan",
    "maavu": "atta", "மாவு": "atta", "பிஸ்கட்": "biscuit", "டீ": "chai", "நூடுல்ஸ்": "noodles", "பவுடர்": "powder",
    "லைஃப்பாய்": "lifebuoy", "லைப்பாய்": "lifebuoy", "லக்ஸ்": "lux", "டெட்டால்": "dettol", "பியர்ஸ்": "pears",
    "ரின்": "rin", "சர்ஃப்": "surf", "சர்ப்": "surf", "எக்செல்": "excel", "எக்ஸல்": "excel", "டைட்": "tide",
    "வீல்": "wheel", "காடி": "ghadi", "ஃபார்ச்சூன்": "fortune", "பார்ச்சூன்": "fortune", "சஃபோலா": "saffola",
    "சபோலா": "saffola", "பார்லே": "parle", "ஜி": "g", "குட்": "good", "டே": "day", "மேரி": "marie",
    "போர்பன்": "bourbon", "மேகி": "maggi", "டாடா": "tata", "ரெட்": "red", "லேபிள்": "label", "ப்ரூ": "bru",
    "ஆசீர்வாத்": "aashirvaad", "கோல்கேட்": "colgate", "விம்": "vim", "ஹார்பிக்": "harpic", "கிளினிக்": "clinic",
    "பிளஸ்": "plus", "குர்குரே": "kurkure", "லேஸ்": "lays", "ஹல்திராம்": "haldiram", "அமுல்": "amul",
    "எவரெஸ்ட்": "everest",
    # requests that are not orders
    "nilluvai": "baaki", "நிலுவை": "baaki", "பாக்கி": "baaki", "kadan": "udhaar", "கடன்": "udhaar",
    "பேலன்ஸ்": "balance", "கிரெடிட்": "credit", "ஆர்டர்": "order", "ஆர்டர்கள்": "orders",
    "enga": "kahan", "engae": "kahan", "எங்கே": "kahan", "எங்க": "kahan", "eppo": "kab", "எப்போ": "kab",
    "எப்போது": "kab", "டெலிவரி": "delivery", "pesanum": "baat karni", "பேசணும்": "baat karni",
    "பேச": "baat karni", "விநியோகஸ்தர்": "distributor", "kadaisi": "pichli", "கடைசி": "pichli",
    "கடந்த": "pichli", "போன": "pichli", "matrum": "aur", "மற்றும்": "aur",
    # filler words
    "anna": "bhai", "அண்ணா": "bhai", "saar": "sir", "சார்": "sir", "um": "aur", "முறை": "", "போலவே": "",
    "thadava": "", "தடவை": "",
}
TANGLISH_MARKERS = {w for w in _IN if w.isascii()} - {"um", "sari", "oru"}
_TAMIL = re.compile(r"[஀-௿]")
_DEVANAGARI = re.compile(r"[ऀ-ॿ]")


# Tamil script -> English letters, for words not in the list above (brand names, new words).
_V = {"அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ii", "உ": "u", "ஊ": "uu", "எ": "e", "ஏ": "ee", "ஐ": "ai", "ஒ": "o", "ஓ": "oo", "ஔ": "au"}
_C = {"க": "k", "ங": "ng", "ச": "ch", "ஞ": "nj", "ட": "t", "ண": "n", "த": "th", "ந": "n", "ப": "p", "ம": "m", "ய": "y",
      "ர": "r", "ல": "l", "வ": "v", "ழ": "zh", "ள": "l", "ற": "r", "ன": "n", "ஜ": "j", "ஷ": "sh", "ஸ": "s", "ஹ": "h"}
_S = {"ா": "aa", "ி": "i", "ீ": "ii", "ு": "u", "ூ": "uu", "ெ": "e", "ே": "ee", "ை": "ai", "ொ": "o", "ோ": "oo", "ௌ": "au"}


def tamil_to_latin(word: str) -> str:
    out, i = [], 0
    while i < len(word):
        ch, nxt = word[i], word[i + 1] if i + 1 < len(word) else ""
        if ch == "ஃ" and nxt == "ப":  # ஃப is "f"
            out.append("f")
            i += 2
            if i < len(word) and word[i] in _S:
                out.append(_S[word[i]])
                i += 1
            elif i < len(word) and word[i] == "்":
                i += 1
            else:
                out.append("a")
            continue
        if ch in _V:
            out.append(_V[ch])
        elif ch in _C:
            out.append(_C[ch])
            if nxt in _S:
                out.append(_S[nxt])
                i += 1
            elif nxt == "்":
                i += 1
            else:
                out.append("a")
        elif ch.isascii():
            out.append(ch)
        i += 1
    return "".join(out)


def sound_key(word: str) -> str:
    """A rough spoken-sound key, so 'laifpaay' (லைஃப்பாய்) ~ 'lifebuoy' and 'kolkeet' ~ 'colgate'."""
    w = word.lower().replace("ph", "f").replace("ch", "c").replace("sh", "s").replace("th", "t").replace("zh", "l")
    w = w.translate(str.maketrans("bfvdgcqzjx", "ppptkkkssk"))
    w = re.sub(r"[aeiouyhw]", "", w)
    return re.sub(r"(.)\1+", r"\1", w)


def set_brands(brands):
    """Brand words a Tamil-script word may sound like; refreshed when a catalogue is imported."""
    keys = {}
    for b in brands:
        for w in b.split():
            if len(w) > 2:
                keys.setdefault(sound_key(w), set()).add(w)
    _BRAND_BY_SOUND.clear()
    _BRAND_BY_SOUND.update({k: v.pop() for k, v in keys.items() if len(v) == 1 and len(k) >= 2})


_BRAND_BY_SOUND: dict = {}
set_brands([p[3] for p in seed.PRODUCTS])


# Hindi (Devanagari) -> Hinglish letters, so typed or spoken Hindi script reads like Hinglish.
_HV = {"अ": "a", "आ": "aa", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऋ": "ri"}
_HS = {"ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ृ": "ri"}
_HC = {"क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
       "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
       "प": "p", "फ": "f", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
       "ष": "sh", "स": "s", "ह": "h", "ड़": "r", "ढ़": "rh", "क़": "k", "ख़": "kh", "ग़": "g", "ज़": "z", "फ़": "f"}
_HI_WORDS = {  # Hindi words whose spelling differs from the Hinglish the engine knows
    "chahie": "chahiye", "bis": "bees", "paiket": "packet", "pekat": "packet", "kartan": "carton", "petti": "peti",
    "litar": "litre", "matra": "quantity", "jodo": "add", "joro": "add", "jorie": "add", "jodie": "add",
    "ghatao": "kam", "nikalo": "hatao", "han": "haan", "nahin": "nahi", "nahi": "nahi", "thik": "theek",
    "sarf": "surf", "kaintsel": "cancel", "kainsal": "cancel", "kensal": "cancel", "dabbe": "dabbe", "unhen": "use", "aitam": "item",
    "aaitam": "item", "dusara": "doosra", "doosara": "doosra",
    "pahala": "pehla", "pahla": "pehla", "tisara": "teesra", "akhiri": "aakhri", "aakhiri": "aakhri", "taid": "tide", "eksel": "excel",
    "lait": "lite", "sabun": "sabun", "tel": "tel", "dabba": "dabba",
}


def hindi_to_latin(word: str) -> str:
    word = word.replace("\u093c", "")  # nukta
    out, i = [], 0
    while i < len(word):
        ch = word[i]
        nxt = word[i + 1] if i + 1 < len(word) else ""
        if ch in _HV:
            out.append(_HV[ch])
        elif ch in _HC:
            out.append(_HC[ch])
            if nxt in _HS:
                out.append(_HS[nxt])
                i += 1
            elif nxt == "्":
                i += 1
            elif (nxt and nxt in "ंँ") or (nxt and nxt != "ः"):
                out.append("a")
        elif ch in "ंँ":
            out.append("n")
        elif ch.isascii():
            out.append(ch)
        i += 1
    return "".join(out)


def hindi_word(w: str) -> str:
    latin = hindi_to_latin(w).lower()
    if latin in _HI_WORDS:
        return _HI_WORDS[latin]
    return _IN.get(latin, _BRAND_BY_SOUND.get(sound_key(latin), latin) if len(latin) > 4 else latin)


def tamil_word(w: str) -> str:
    """A Tamil-script word not in the list: the brand it sounds like, else its English-letter spelling."""
    latin = tamil_to_latin(w)
    return _BRAND_BY_SOUND.get(sound_key(latin), latin)


_PHRASES = [  # whole phrases first: "innum oru item" is "another item", not "1 more"
    (re.compile(r"\b(innum|inn?o+a?ru|innaru|extra|aur|ek aur|one more)\s+(oru|ek|1|one)?\s*(item|porul|saman|cheez|product)\w*", re.I), " aur "),
    (re.compile(r"\b(oru|ek|1|one)\s+(item|porul|product)\w*\s+(add|extra|aur|vendum|venum|chahiye)\w*", re.I), " aur "),
    (re.compile(r"\b(ly|lai|lay|life|lie|live|lyf|laif)\s*-?\s*(boy|buoy|boi|bay)\b", re.I), "lifebuoy"),
    (re.compile(r"\b(\d+)-?(a|ai|um)\b", re.I), r"\1"),  # Tamil endings on numbers: "50-a", "50ai"
    (re.compile(r"\b(ly|lai)\s+(saf+ola)\b", re.I), "saffola"),
]


def to_hinglish(text: str) -> str:
    """Tamil-script and Tanglish words -> Hinglish words; everything else unchanged."""
    if not text:
        return text
    for rx, to in _PHRASES:
        text = rx.sub(to, text)
    words = []
    for w in re.split(r"\s+", text.strip()):
        k = w.lower().strip(".,!?;:")
        words.append(_IN[k] if k in _IN else tamil_word(w) if _TAMIL.search(w) else hindi_word(w) if _DEVANAGARI.search(w) else w)
    return " ".join(words)


def original_phrase(original: str, phrase: str) -> str:
    """The retailer's own words for a phrase the engine read in Hinglish.
    "லைஃப்பாய் சோப்" was read as "lifebuoy choop"; the read-back should show the Tamil words.
    Finds the shortest run of original words whose Hinglish reading contains the phrase in order."""
    words, want = re.split(r"\s+", (original or "").strip()), (phrase or "").lower().split()
    seq = [(h.lower(), i) for i, w in enumerate(words) for h in to_hinglish(w).split()]
    best = None
    for s in range(len(seq)):
        if not want or seq[s][0] != want[0]:
            continue
        j, k = s, 0
        while j < len(seq) and k < len(want):
            k += seq[j][0] == want[k]
            j += 1
        if k == len(want) and (best is None or seq[j - 1][1] - seq[s][1] < best[1] - best[0]):
            best = (seq[s][1], seq[j - 1][1])
    return " ".join(words[best[0]:best[1] + 1]) if best else phrase


def detect(text: str):
    """The language a message is written in, if it is clearly not Hinglish."""
    if _TAMIL.search(text or ""):
        return "ta"
    if _DEVANAGARI.search(text or ""):
        return "hi"
    words = set(re.findall(r"[a-z]+", (text or "").lower()))
    return "ta" if len(words & TANGLISH_MARKERS) >= 1 else None


# ---------- output: Hinglish templates -> Tamil / Hindi ----------
A = r"(₹[\d,]+)"  # an amount
ID = r"(BO-\d+|H-\d+|\S+)"
# (pattern, Tamil, Hindi). Applied in order; the first that matches a sentence replaces it.
_OUT = [
    (r"Namaste (.+?)! Aapka pichla order (\d+) din pehle aaya tha\. Aapke usual items: (.+?)\. Wahi phir bhej dein\? Bas 'haan' boliye\.",
     r"வணக்கம் \1! உங்கள் கடைசி ஆர்டர் \2 நாட்களுக்கு முன் வந்தது. வழக்கமான பொருட்கள்: \3. அதையே மீண்டும் அனுப்பலாமா? 'ஆமாம்' என்று சொல்லுங்கள்.",
     r"नमस्ते \1! आपका पिछला ऑर्डर \2 दिन पहले आया था। आपके रोज़ के आइटम: \3। वही फिर भेज दें? बस 'हाँ' बोलिए।"),
    (r"Namaste (.+?)! Aapka " + A + r" bakaya hai\. Suvidha ho to UPI se bhej dein: (\S+)\. Dhanyavaad!",
     r"வணக்கம் \1! உங்கள் நிலுவை \2. வசதியாக இருந்தால் UPI மூலம் அனுப்புங்கள்: \3. நன்றி!",
     r"नमस्ते \1! आपका \2 बकाया है। सुविधा हो तो UPI से भेज दें: \3। धन्यवाद!"),
    (r"Yeh order pehle hi ban chuka hai: (\S+)\. Wahi order ID wapas diya, duplicate nahi bana\.",
     r"இந்த ஆர்டர் ஏற்கனவே பதிவாகிவிட்டது: \1. அதே ஆர்டர் ID தான், புதியது உருவாகவில்லை.",
     r"यह ऑर्डर पहले ही बन चुका है: \1. वही ऑर्डर ID वापस दिया, नया नहीं बना।"),
    (r"✅ Order (\S+) confirm\. (\d+) item · " + A + r"\. Delivery (.+?)\. Dhanyavaad!",
     r"✅ ஆர்டர் \1 உறுதி. \2 பொருள் · \3. டெலிவரி \4. நன்றி!",
     r"✅ ऑर्डर \1 कन्फ़र्म। \2 आइटम · \3। डिलीवरी \4। धन्यवाद!"),
    (r"⏳ Order (\S+) \(" + A + r"\) distributor ki approval ke liye bheja hai\. Abhi accept nahi hua hai; approve hote hi bata denge\.",
     r"⏳ ஆர்டர் \1 (\2) விநியோகஸ்தரின் ஒப்புதலுக்கு அனுப்பப்பட்டது. இன்னும் ஏற்கப்படவில்லை; ஒப்புதல் கிடைத்ததும் சொல்கிறோம்.",
     r"⏳ ऑर्डर \1 (\2) डिस्ट्रीब्यूटर की मंज़ूरी के लिए भेजा है। अभी स्वीकार नहीं हुआ है; मंज़ूरी मिलते ही बता देंगे।"),
    (r"⏳ Order (\S+) distributor ki approval ke liye bheja hai\. Abhi accept nahi hua hai; approve hote hi bata denge\.",
     r"⏳ ஆர்டர் \1 விநியோகஸ்தரின் ஒப்புதலுக்கு அனுப்பப்பட்டது. இன்னும் ஏற்கப்படவில்லை; ஒப்புதல் கிடைத்ததும் சொல்கிறோம்.",
     r"⏳ ऑर्डर \1 डिस्ट्रीब्यूटर की मंज़ूरी के लिए भेजा है। अभी स्वीकार नहीं हुआ है; मंज़ूरी मिलते ही बता देंगे।"),
    (r"✅ Order (\S+) accept ho gaya\. Total " + A + r"\. Delivery (.+?)\.",
     r"✅ ஆர்டர் \1 ஏற்கப்பட்டது. மொத்தம் \2. டெலிவரி \3.",
     r"✅ ऑर्डर \1 स्वीकार हो गया। कुल \2। डिलीवरी \3।"),
    (r"Order (\S+) distributor ne reject kiya hai\. Zarurat ho toh naya order bhejiye\.",
     r"ஆர்டர் \1 விநியோகஸ்தரால் நிராகரிக்கப்பட்டது. தேவைப்பட்டால் புதிய ஆர்டர் அனுப்புங்கள்.",
     r"ऑर्डर \1 डिस्ट्रीब्यूटर ने रिजेक्ट किया है। ज़रूरत हो तो नया ऑर्डर भेजिए।"),
    (r"Order (\S+): (.+?) ka stock khatam ho gaya\. Uski jagah (.+?) \(" + A + r", " + A + r" zyada\) bhej dein\? Haan ya nahi\?",
     r"ஆர்டர் \1: \2 ஸ்டாக் தீர்ந்துவிட்டது. அதற்குப் பதிலாக \3 (\4, \5 அதிகம்) அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?",
     r"ऑर्डर \1: \2 का स्टॉक ख़त्म हो गया। उसकी जगह \3 (\4, \5 ज़्यादा) भेज दें? हाँ या नहीं?"),
    (r"Order (\S+): (.+?) ka stock khatam ho gaya\. Uski jagah (.+?) \(" + A + r", " + A + r" kam\) bhej dein\? Haan ya nahi\?",
     r"ஆர்டர் \1: \2 ஸ்டாக் தீர்ந்துவிட்டது. அதற்குப் பதிலாக \3 (\4, \5 குறைவு) அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?",
     r"ऑर्डर \1: \2 का स्टॉक ख़त्म हो गया। उसकी जगह \3 (\4, \5 कम) भेज दें? हाँ या नहीं?"),
    (r"Order (\S+): (.+?) ka stock khatam ho gaya\. Uski jagah (.+?) \(" + A + r", same price\) bhej dein\? Haan ya nahi\?",
     r"ஆர்டர் \1: \2 ஸ்டாக் தீர்ந்துவிட்டது. அதற்குப் பதிலாக \3 (\4, அதே விலை) அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?",
     r"ऑर्डर \1: \2 का स्टॉक ख़त्म हो गया। उसकी जगह \3 (\4, वही दाम) भेज दें? हाँ या नहीं?"),
    (r"Order (\S+): (.+?) ka stock khatam ho gaya\. Uski jagah (.+?) \(" + A + r"\) bhej dein\? Haan ya nahi\?",
     r"ஆர்டர் \1: \2 ஸ்டாக் தீர்ந்துவிட்டது. அதற்குப் பதிலாக \3 (\4) அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?",
     r"ऑर्डर \1: \2 का स्टॉक ख़त्म हो गया। उसकी जगह \3 (\4) भेज दें? हाँ या नहीं?"),
    (r"Theek hai, (.+?) ki jagah (.+?) bhejenge\. Naya total " + A + r"\.",
     r"சரி, \1 க்குப் பதிலாக \2 அனுப்புவோம். புதிய மொத்தம் \3.",
     r"ठीक है, \1 की जगह \2 भेजेंगे। नया कुल \3।"),
    (r"Theek hai, (.+?) hata diya\. Baaki order bhejenge\. Naya total " + A + r"\.",
     r"சரி, \1 நீக்கப்பட்டது. மீதி ஆர்டரை அனுப்புவோம். புதிய மொத்தம் \2.",
     r"ठीक है, \1 हटा दिया। बाकी ऑर्डर भेजेंगे। नया कुल \2।"),
    (r"Theek hai, (.+?) hata diya\. Order mein aur kuch nahi bacha, isliye cancel ho gaya\.",
     r"சரி, \1 நீக்கப்பட்டது. ஆர்டரில் வேறு எதுவும் இல்லை, எனவே ரத்து செய்யப்பட்டது.",
     r"ठीक है, \1 हटा दिया। ऑर्डर में और कुछ नहीं बचा, इसलिए कैंसल हो गया।"),
    (r'"(.+?)" matlab (.+?)\? Haan ya nahi\?',
     r'"\1" என்றால் \2 தானா? ஆமாம் அல்லது வேண்டாம்?',
     r'"\1" मतलब \2? हाँ या नहीं?'),
    (r"Yeh sawaal ab khatam ho gaya hai\.", "இந்தக் கேள்வி இப்போது முடிந்துவிட்டது.", "यह सवाल अब ख़त्म हो गया है।"),
    (r"Namaste (.+?)! Aapka pichla order (\d+) din pehle aaya tha \((.*)\)\. Wahi phir bhej dein\?",
     r"வணக்கம் \1! உங்கள் கடைசி ஆர்டர் \2 நாட்களுக்கு முன் வந்தது (\3). அதையே மீண்டும் அனுப்பலாமா?",
     r"नमस्ते \1! आपका पिछला ऑर्डर \2 दिन पहले आया था (\3)। वही फिर भेज दें?"),
    (r"Namaste (.+?)! Aapka pichla order kuch din pehle aaya tha \((.*)\)\. Wahi phir bhej dein\?",
     r"வணக்கம் \1! உங்கள் கடைசி ஆர்டர் சில நாட்களுக்கு முன் வந்தது (\2). அதையே மீண்டும் அனுப்பலாமா?",
     r"नमस्ते \1! आपका पिछला ऑर्डर कुछ दिन पहले आया था (\2)। वही फिर भेज दें?"),
    (r"Woh item phir se boliye, naam aur quantity ke saath\?", r"அந்தப் பொருளை பெயர் மற்றும் அளவுடன் மீண்டும் சொல்லுங்கள்?",
     r"वह आइटम नाम और मात्रा के साथ फिर से बोलिए?"),
    (r"(.+?) ke baad wala item phir se boliye\?", r"\1 க்கு அடுத்த பொருளை மீண்டும் சொல்லுங்கள்?", r"\1 के बाद वाला आइटम फिर से बोलिए?"),
    (r"(.+?) kaunsa pack, (.+?)\?", r"\1 எந்த பேக், \2?", r"\1 कौन सा पैक, \2?"),
    (r"(.+?) kaunsa chahiye, (.+?)\?", r"\1: எது வேண்டும், \2?", r"\1 कौन सा चाहिए, \2?"),
    (r"(.+?) kitna chahiye\?", r"\1 எவ்வளவு வேண்டும்?", r"\1 कितना चाहिए?"),
    (r"(.+?): (\d+ \w+), sahi hai\? Yeh aam order se kaafi zyada hai\.", r"\1: \2, சரியா? இது வழக்கமான அளவை விட மிக அதிகம்.",
     r"\1: \2, सही है? यह आम ऑर्डर से काफ़ी ज़्यादा है।"),
    (r"(\d+ \w+), sahi hai\?", r"\1, சரியா?", r"\1, सही है?"),
    (r"(.+?) sirf (\d+ \w+) hai\. (\d+ \w+) bhej dein\? Haan ya nahi\?",
     r"\1 \2 மட்டுமே உள்ளது. \3 அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?",
     r"\1 सिर्फ़ \2 है। \3 भेज दें? हाँ या नहीं?"),
    (r"(.+?) ka stock nahi hai\. (.+?) bhej dein\? Haan ya nahi\?",
     r"\1 ஸ்டாக் இல்லை. \2 அனுப்பலாமா? ஆமாம் அல்லது வேண்டாம்?", r"\1 का स्टॉक नहीं है। \2 भेज दें? हाँ या नहीं?"),
    (r"(.+?) ka stock nahi hai\. Yeh item hata diya\.", r"\1 ஸ்டாக் இல்லை. இந்தப் பொருள் நீக்கப்பட்டது.",
     r"\1 का स्टॉक नहीं है। यह आइटम हटा दिया।"),
    (r"Maaf kijiye, phir se boliye\?", "மன்னிக்கவும், மீண்டும் சொல்லுங்கள்?", "माफ़ कीजिए, फिर से बोलिए?"),
    (r"Theek hai, distributor isko confirm karega\.", "சரி, விநியோகஸ்தர் இதை உறுதி செய்வார்.", "ठीक है, डिस्ट्रीब्यूटर इसे कन्फ़र्म करेगा।"),
    (r"Haan ya nahi boliye\.", "ஆமாம் அல்லது வேண்டாம் என்று சொல்லுங்கள்.", "हाँ या नहीं बोलिए।"),
    (r"Samajh nahi aaya\. (.+?)\?", r"புரியவில்லை. \1?", r"समझ नहीं आया। \1?"),
    (r"Kitna\? Number boliye\.", "எவ்வளவு? எண்ணைச் சொல்லுங்கள்.", "कितना? नंबर बोलिए।"),
    (r"Kaunsa item hatayein\? Item ka naam ya number boliye, jaise 'doosra item hatao'\.",
     "எந்தப் பொருளை நீக்க வேண்டும்? பெயர் அல்லது எண்ணைச் சொல்லுங்கள், உதா. 'இரண்டாவது பொருளை நீக்கு'.",
     "कौन सा आइटम हटाएँ? आइटम का नाम या नंबर बोलिए, जैसे 'दूसरा आइटम हटाओ'।"),
    (r"Order mein kuch nahi bacha, isliye order cancel kar diya\.", "ஆர்டரில் எதுவும் இல்லை, எனவே ஆர்டர் ரத்து செய்யப்பட்டது.",
     "ऑर्डर में कुछ नहीं बचा, इसलिए ऑर्डर कैंसल कर दिया।"),
    (r"Theek hai, woh item hata diya\.", "சரி, அந்தப் பொருள் நீக்கப்பட்டது.", "ठीक है, वह आइटम हटा दिया।"),
    (r"(.+?) abhi stock mein nahi hai\.", r"\1 இப்போது ஸ்டாக்கில் இல்லை.", r"\1 अभी स्टॉक में नहीं है।"),
    (r"Sirf (.+?) stock mein hai\.", r"\1 மட்டுமே ஸ்டாக்கில் உள்ளது.", r"सिर्फ़ \1 स्टॉक में है।"),
    (r"Yeh item order mein nahi hai\. Order mein hai: (.+?)\. Kaunsa hatayein\?",
     r"இந்தப் பொருள் ஆர்டரில் இல்லை. ஆர்டரில் உள்ளது: \1. எதை நீக்க வேண்டும்?",
     r"यह आइटम ऑर्डर में नहीं है। ऑर्डर में है: \1। कौन सा हटाएँ?"),
    (r"Limit ke andar chahiye toh 'limit ke andar' boliye\.", "லிமிட்டுக்குள் வேண்டுமென்றால் 'லிமிட்டுக்குள்' என்று சொல்லுங்கள்.",
     "लिमिट के अंदर चाहिए तो 'लिमिट के अंदर' बोलिए।"),
    (r"Theek hai, credit limit ke andar kar diya\.", "சரி, கிரெடிட் லிமிட்டுக்குள் மாற்றப்பட்டது.", "ठीक है, क्रेडिट लिमिट के अंदर कर दिया।"),
    (r"Credit limit mein kuch nahi aata\. Pehle bakaya bhariye\.", "கிரெடிட் லிமிட்டுக்குள் எதுவும் வரவில்லை. முதலில் நிலுவையைச் செலுத்துங்கள்.",
     "क्रेडिट लिमिट में कुछ नहीं आता। पहले बकाया भरिए।"),
    (r"Kaunsa item badlein\? Item ka naam aur quantity boliye, jaise '(.+?)'\.",
     r"எந்தப் பொருளை மாற்ற வேண்டும்? பெயரும் அளவும் சொல்லுங்கள், உதா. '\1'.", r"कौन सा आइटम बदलें? आइटम का नाम और मात्रा बोलिए, जैसे '\1'।"),
    (r"Kaunsa hatayein\? (.+?)\?", r"எதை நீக்க வேண்டும்? \1?", r"कौन सा हटाएँ? \1?"),
    (r"Order pehle se credit limit ke andar hai\.", "ஆர்டர் ஏற்கனவே கிரெடிட் லிமிட்டுக்குள் உள்ளது.", "ऑर्डर पहले से क्रेडिट लिमिट के अंदर है।"),
    (r"Theek hai, (.+?) se (\d+) kam kar diya\.", r"சரி, \1 இல் \2 குறைக்கப்பட்டது.", r"ठीक है, \1 से \2 कम कर दिया।"),
    (r"Theek hai, (.+?) hata diya\.", r"சரி, \1 நீக்கப்பட்டது.", r"ठीक है, \1 हटा दिया।"),
    (r"Order khaali hai\. Kya bhejna hai\?", "ஆர்டர் காலியாக உள்ளது. என்ன அனுப்ப வேண்டும்?", "ऑर्डर ख़ाली है। क्या भेजना है?"),
    (r"(\d+) item · Total " + A + r"\.", r"\1 பொருள் · மொத்தம் \2.", r"\1 आइटम · कुल \2।"),
    (r"Total " + A + r"\.", r"மொத்தம் \1.", r"कुल \1।"),
    (r"(\d+) item pehchana nahi gaya, distributor check karega\.",
     r"\1 பொருள் அடையாளம் காணப்படவில்லை, விநியோகஸ்தர் சரிபார்ப்பார்.", r"\1 आइटम पहचाना नहीं गया, डिस्ट्रीब्यूटर चेक करेगा।"),
    (r"Aapki credit limit se " + A + r" zyada hai, isliye order distributor approval ke liye jayega\.",
     r"உங்கள் கிரெடிட் லிமிட்டை விட \1 அதிகம், எனவே ஆர்டர் விநியோகஸ்தர் ஒப்புதலுக்குச் செல்லும்.",
     r"आपकी क्रेडिट लिमिट से \1 ज़्यादा है, इसलिए ऑर्डर डिस्ट्रीब्यूटर की मंज़ूरी के लिए जाएगा।"),
    (r"Offer: (\d+) (\w+) par (\d+) \w+ free\. (\d+) \w+ aur lene par \d+ free milega\.",
     r"ஆஃபர்: \1 \2 க்கு \3 இலவசம். இன்னும் \4 வாங்கினால் \3 இலவசம்.",
     r"ऑफ़र: \1 \2 पर \3 फ़्री। \4 और लेने पर \3 फ़्री मिलेगा।"),
    (r"Scheme: (.+?) free\.", r"ஸ்கீம்: \1 இலவசம்.", r"स्कीम: \1 फ़्री।"),
    (r"Order bhej doon\? Haan ya badlo\?", "ஆர்டர் அனுப்பட்டுமா? ஆமாம் அல்லது மாற்று?", "ऑर्डर भेज दूँ? हाँ या बदलो?"),
    (r"Order bhej doon\?", "ஆர்டர் அனுப்பட்டுமா?", "ऑर्डर भेज दूँ?"),
    (r"Aapka bakaya " + A + r" hai\.", r"உங்கள் நிலுவை \1.", r"आपका बकाया \1 है।"),
    (r"Billing ke liye pending orders: " + A + r"\.", r"பில்லிங்கிற்கு காத்திருக்கும் ஆர்டர்கள்: \1.",
     r"बिलिंग के लिए पेंडिंग ऑर्डर: \1।"),
    (r"Credit limit " + A + r" hai, toh abhi " + A + r" tak ka order bhej sakte hain\.",
     r"கிரெடிட் லிமிட் \1, எனவே இப்போது \2 வரை ஆர்டர் அனுப்பலாம்.",
     r"क्रेडिट लिमिट \1 है, तो अभी \2 तक का ऑर्डर भेज सकते हैं।"),
    (r"Abhi aapka koi order nahi mila\. Naya order boliye\.", "உங்கள் ஆர்டர் எதுவும் இல்லை. புதிய ஆர்டர் சொல்லுங்கள்.",
     "अभी आपका कोई ऑर्डर नहीं मिला। नया ऑर्डर बोलिए।"),
    (r"Aapka order (\S+) \(" + A + r"\) ", r"உங்கள் ஆர்டர் \1 (\2): ", r"आपका ऑर्डर \1 (\2) "),
    (r"Pichle orders: ", "முந்தைய ஆர்டர்கள்: ", "पिछले ऑर्डर: "),
    (r"Theek hai, distributor ki team ko bata diya \(request (\S+)\)\. Woh jaldi aapko call karenge\.",
     r"சரி, விநியோகஸ்தர் குழுவிடம் சொல்லிவிட்டோம் (கோரிக்கை \1). அவர்கள் விரைவில் உங்களை அழைப்பார்கள்.",
     r"ठीक है, डिस्ट्रीब्यूटर की टीम को बता दिया (रिक्वेस्ट \1)। वे जल्दी आपको कॉल करेंगे।"),
    (r"Kaunsa item badlein\? Naya item boliye, ya hatane ke liye 'Surf hatao' boliye\.",
     "எந்தப் பொருளை மாற்ற வேண்டும்? புதிய பொருளைச் சொல்லுங்கள், அல்லது நீக்க 'Surf நீக்கு' என்று சொல்லுங்கள்.",
     "कौन सा आइटम बदलें? नया आइटम बोलिए, या हटाने के लिए 'Surf हटाओ' बोलिए।"),
    (r"Kaunsa item badlein\? Naya item boliye, jaise '(.+?)'\.",
     r"எந்தப் பொருளை மாற்ற வேண்டும்? புதிய பொருளைச் சொல்லுங்கள், உதா. '\1'.",
     r"कौन सा आइटम बदलें? नया आइटम बोलिए, जैसे '\1'।"),
    (r"Order badlein ya cancel karein\?", "ஆர்டரை மாற்றவா அல்லது ரத்து செய்யவா?", "ऑर्डर बदलें या कैंसल करें?"),
    (r"Haan ya badlo boliye\.", "ஆமாம் அல்லது மாற்று என்று சொல்லுங்கள்.", "हाँ या बदलो बोलिए।"),
    (r"Order cancel kar diya\.", "ஆர்டர் ரத்து செய்யப்பட்டது.", "ऑर्डर कैंसल कर दिया।"),
    (r"Kaunsa item badlein\?", "எந்தப் பொருளை மாற்ற வேண்டும்?", "कौन सा आइटम बदलें?"),
    (r"Item ka naam aur quantity boliye, jaise '(.+?)'\.", r"பொருளின் பெயரும் அளவும் சொல்லுங்கள், உதா. '\1'.",
     r"आइटम का नाम और मात्रा बोलिए, जैसे '\1'।"),
    (r"Pichla order current prices ke saath load kiya\.", "கடைசி ஆர்டர் இன்றைய விலையுடன் ஏற்றப்பட்டது.",
     "पिछला ऑर्डर आज के दाम के साथ लोड किया।"),
    (r"Aapka order abhi poora nahi hua hai\. Pichle sawaal ka jawab dijiye, ya naya order boliye\.",
     "உங்கள் ஆர்டர் இன்னும் முடியவில்லை. முந்தைய கேள்விக்கு பதில் சொல்லுங்கள், அல்லது புதிய ஆர்டர் சொல்லுங்கள்.",
     "आपका ऑर्डर अभी पूरा नहीं हुआ है। पिछले सवाल का जवाब दीजिए, या नया ऑर्डर बोलिए।"),
    (r"Order (\S+) \(" + A + r"\) cancel kar diya\. Stock aur credit wapas ho gaye\.",
     r"ஆர்டர் \1 (\2) ரத்து செய்யப்பட்டது. ஸ்டாக்கும் கிரெடிட்டும் திரும்பின.",
     r"ऑर्डर \1 (\2) कैंसल कर दिया। स्टॉक और क्रेडिट वापस हो गए।"),
    (r"Cancel ya badalne ke liye koi khula order nahi hai\. Billing ho chuke order ke liye distributor se baat kijiye\.",
     "ரத்து செய்ய அல்லது மாற்ற திறந்த ஆர்டர் எதுவும் இல்லை. பில் ஆன ஆர்டருக்கு விநியோகஸ்தரிடம் பேசுங்கள்.",
     "कैंसल या बदलने के लिए कोई खुला ऑर्डर नहीं है। बिल हो चुके ऑर्डर के लिए डिस्ट्रीब्यूटर से बात कीजिए।"),
    (r"Order (\S+) khol diya\.", r"ஆர்டர் \1 திறக்கப்பட்டது.", r"ऑर्डर \1 खोल दिया।"),
    (r"Naya order bhejte hi (\S+) cancel ho jayega\.", r"புதிய ஆர்டர் அனுப்பியதும் \1 ரத்தாகும்.",
     r"नया ऑर्डर भेजते ही \1 कैंसल हो जाएगा।"),
    (r"Order (\S+) ki billing shuru ho chuki thi, isliye naya order alag se bana\.",
     r"ஆர்டர் \1 ஏற்கனவே பில்லிங்கில் உள்ளது, எனவே புதிய ஆர்டர் தனியாக உருவானது.",
     r"ऑर्डर \1 की बिलिंग शुरू हो चुकी थी, इसलिए नया ऑर्डर अलग से बना।"),
    (r"UPI se abhi bhar sakte hain: (.+?)\.", r"UPI மூலம் இப்போதே செலுத்தலாம்: \1.", r"UPI से अभी भर सकते हैं: \1।"),
    (r"(₹[\d,]+) ka payment mil gaya, dhanyavaad! Naya bakaya (₹[\d,]+)\.",
     r"\1 பணம் கிடைத்தது, நன்றி! புதிய நிலுவை \2.", r"\1 का पेमेंट मिल गया, धन्यवाद! नया बकाया \2।"),
    (r"Theek hai, ab se (.+?) mein baat karenge\.", r"சரி, இனி \1 இல் பேசுவோம்.", r"ठीक है, अब से \1 में बात करेंगे।"),
]
_COMPILED = [(re.compile(p), ta, hi) for p, ta, hi in _OUT]

_WORDS = {
    "ta": {"billing ke liye taiyaar hai": "பில்லிங்கிற்கு தயார்", "billing ho gayi hai, dispatch hoga": "பில் ஆனது, விரைவில் அனுப்பப்படும்",
           "distributor ki approval ka intezaar hai": "விநியோகஸ்தர் ஒப்புதலுக்காக காத்திருக்கிறது",
           "reject hua hai": "நிராகரிக்கப்பட்டது", "cancel ho gaya hai": "ரத்து செய்யப்பட்டது",
           "aapke jawab ka intezaar hai": "உங்கள் பதிலுக்காக காத்திருக்கிறது",
           " ya ": " அல்லது ", "kal (": "நாளை (", "parson (": "நாளை மறுநாள் (", "Somvar (": "திங்கள் (",
           "Mangalvar (": "செவ்வாய் (", "Budhvar (": "புதன் (", "Guruvar (": "வியாழன் (", "Shukravar (": "வெள்ளி (",
           "Shanivar (": "சனி (", "Ravivar (": "ஞாயிறு ("},
    "hi": {"billing ke liye taiyaar hai": "बिलिंग के लिए तैयार है", "billing ho gayi hai, dispatch hoga": "बिल हो गया है, डिस्पैच होगा",
           "distributor ki approval ka intezaar hai": "डिस्ट्रीब्यूटर की मंज़ूरी का इंतज़ार है", "reject hua hai": "रिजेक्ट हुआ है",
           "cancel ho gaya hai": "कैंसल हो गया है", "aapke jawab ka intezaar hai": "आपके जवाब का इंतज़ार है",
           " ya ": " या ", "kal (": "कल (", "parson (": "परसों (", "Somvar (": "सोमवार (", "Mangalvar (": "मंगलवार (",
           "Budhvar (": "बुधवार (", "Guruvar (": "गुरुवार (", "Shukravar (": "शुक्रवार (", "Shanivar (": "शनिवार (",
           "Ravivar (": "रविवार ("},
}
_UNITS = {"ta": {"carton": "கார்டன்", "packet": "பாக்கெட்", "peti": "பெட்டி", "dabba": "டப்பா", "darjan": "டஜன்", "pc": "பீஸ்",
                 "item": "பொருள்"},
          "hi": {"carton": "कार्टन", "packet": "पैकेट", "peti": "पेटी", "dabba": "डब्बा", "darjan": "दर्जन", "pc": "पीस",
                 "item": "आइटम"}}
_BUTTONS = {
    "ta": {"Haan": "ஆமாம்", "Badlo": "மாற்று", "Cancel": "ரத்து", "Nahi": "வேண்டாம்", "Haan, badal do": "ஆமாம், மாற்றுங்கள்",
           "Nahi, hata do": "வேண்டாம், நீக்குங்கள்", "Pichli baar jaisa bhej do": "கடந்த முறை போலவே அனுப்புங்கள்"},
    "hi": {"Haan": "हाँ", "Badlo": "बदलो", "Cancel": "कैंसल", "Nahi": "नहीं", "Haan, badal do": "हाँ, बदल दो",
           "Nahi, hata do": "नहीं, हटा दो", "Pichli baar jaisa bhej do": "पिछली बार जैसा भेज दो"},
}
# What a translated button sends back, so the rules engine reads it the same as the Hinglish button.
_BUTTON_BACK = {v: k for lang in _BUTTONS.values() for k, v in lang.items()}


def tr(text: str, lang: str) -> str:
    """Translate one bot reply. Hinglish is the source language, so it is returned unchanged."""
    if lang not in ("ta", "hi") or not text:
        return text
    col = 1 if lang == "ta" else 2
    for rx, *outs in _COMPILED:
        text = rx.sub(outs[col - 1], text)
    for a, b in _WORDS[lang].items():
        text = text.replace(a, b)
    text = re.sub(r"\b(carton|packet|peti|dabba|darjan|pc|item)\b", lambda m: _UNITS[lang][m.group(1)], text)
    if lang == "hi":
        text = text.replace(". ", "। ").rstrip(".") + ("।" if text.endswith(".") else "")
    return text


def tr_buttons(buttons, lang):
    return [_BUTTONS.get(lang, {}).get(b, b) for b in buttons] if lang in _BUTTONS else buttons


def button_back(text: str) -> str:
    """A tapped translated button is read as its Hinglish meaning."""
    return _BUTTON_BACK.get(text.strip(), text)


# Hinglish words that mean a sentence was not translated by any template.
_HINGLISH = {"hai", "hain", "nahi", "kar", "karo", "kijiye", "boliye", "bhej", "bhejiye", "aap", "aapka", "aapki", "mein",
             "kya", "ho", "gaya", "gayi", "toh", "jaise", "kitna", "chahiye", "sahi", "theek", "liye", "ke", "ki", "ka", "se"}


def fully_translated(text: str) -> bool:
    return not (set(re.findall(r"[a-z]+", text.lower())) & _HINGLISH)
