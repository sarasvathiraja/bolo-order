"""Sample data for one distributor: 40 FMCG products and 5 kirana retailers.

All names, prices and balances are sample values for the demo.
Each product: sku, name, category, brand, pack rank (1 = smallest pack),
units per carton, price per unit (rupees), stock in units, spoken aliases.
"""

# "@demo" is not a real UPI handle, so the sample pay link can never move money.
DISTRIBUTOR = {"id": "d1", "name": "Agarwal Distributors", "upi_id": "agarwaldistributors@demo"}

PRODUCTS = [
    ("LB125", "Lifebuoy 125 g", "soap", "lifebuoy", 1, 72, 30, 4000, ["laal sabun", "lal sabun", "laal wala sabun", "lal wala sabun", "lifebuoy", "lifeboy"]),
    ("LX100", "Lux 100 g", "soap", "lux", 1, 72, 34, 3000, ["lux", "gulabi sabun"]),
    ("DT125", "Dettol Soap 125 g", "soap", "dettol", 1, 72, 48, 1500, ["dettol sabun", "dettol soap"]),
    ("PE125", "Pears 125 g", "soap", "pears", 1, 72, 58, 900, ["pears"]),
    ("RN250", "Rin Bar 250 g", "soap", "rin", 1, 48, 22, 2000, ["rin", "rin bar"]),
    ("SE500", "Surf Excel 500 g", "detergent", "surf", 1, 24, 110, 600, ["surf", "surf excel"]),
    ("SE1K", "Surf Excel 1 kg", "detergent", "surf", 2, 12, 210, 400, ["surf", "surf excel"]),
    ("GH1K", "Ghadi Detergent 1 kg", "detergent", "ghadi", 2, 12, 75, 500, ["ghadi", "ghadi powder"]),
    ("TD1K", "Tide 1 kg", "detergent", "tide", 2, 12, 165, 0, ["tide"]),
    ("WH1K", "Wheel 1 kg", "detergent", "wheel", 2, 12, 70, 500, ["wheel"]),
    ("FS1L", "Fortune Soyabean Oil 1 L", "oil", "fortune", 1, 12, 165, 600, ["fortune", "fortune tel"]),
    ("SG1L", "Saffola Gold 1 L", "oil", "saffola", 1, 12, 210, 300, ["saffola", "safola", "saffola gold"]),
    ("FM1L", "Fortune Mustard Oil 1 L", "oil", "fortune mustard", 1, 12, 180, 300, ["sarson tel", "sarson ka tel", "mustard"]),
    ("SG5L", "Saffola Gold 5 L", "oil", "saffola", 2, 4, 1000, 120, ["saffola", "safola", "saffola gold"]),
    ("SA1L", "Saffola Active 1 L", "oil", "saffola", 1, 12, 195, 200, ["saffola active", "safola active", "saffola", "safola"]),
    ("GW1L", "Gold Winner Groundnut Oil 1 L", "oil", "gold winner", 1, 12, 190, 300,
     ["groundnut oil", "groundnut", "kadalai ennai", "kadalai ennei", "moongphali tel", "mungfali tel"]),
    ("GW5L", "Gold Winner Groundnut Oil 5 L", "oil", "gold winner", 2, 4, 900, 100,
     ["groundnut oil", "groundnut", "kadalai ennai", "kadalai ennei", "moongphali tel", "mungfali tel"]),
    ("ID1L", "Idhayam Gingelly Oil 1 L", "oil", "idhayam", 1, 12, 320, 200, ["gingelly oil", "gingelly", "nallennai", "nalla ennai", "til ka tel", "til tel"]),
    ("ID500", "Idhayam Gingelly Oil 500 ml", "oil", "idhayam", 0, 24, 165, 300, ["gingelly oil", "gingelly", "nallennai", "nalla ennai", "til ka tel", "til tel"]),
    ("PG80", "Parle-G 80 g", "biscuit", "parle g", 1, 96, 10, 6000, ["parle g", "parle"]),
    ("PG250", "Parle-G 250 g", "biscuit", "parle g", 2, 36, 30, 1500, ["parle g", "parle"]),
    ("GD100", "Good Day 100 g", "biscuit", "good day", 1, 60, 30, 1800, ["good day", "goodday"]),
    ("MR250", "Marie Gold 250 g", "biscuit", "marie", 1, 36, 40, 900, ["marie", "marie gold"]),
    ("BB100", "Bourbon 100 g", "biscuit", "bourbon", 1, 60, 30, 900, ["bourbon"]),
    ("MG70", "Maggi 70 g", "noodles", "maggi", 1, 96, 14, 4000, ["maggi"]),
    ("MG280", "Maggi 280 g", "noodles", "maggi", 2, 24, 56, 800, ["maggi"]),
    ("TT250", "Tata Tea Premium 250 g", "tea", "tata tea", 1, 40, 140, 800, ["tata tea", "tata chai"]),
    ("RL250", "Red Label 250 g", "tea", "red label", 1, 40, 135, 800, ["red label"]),
    ("BR100", "Bru Coffee 100 g", "coffee", "bru", 1, 48, 150, 300, ["bru", "coffee"]),
    ("AA5K", "Aashirvaad Atta 5 kg", "atta", "aashirvaad", 1, 4, 260, 300, ["aashirvaad", "ashirwad", "aashirvaad atta"]),
    ("AA10K", "Aashirvaad Atta 10 kg", "atta", "aashirvaad", 2, 2, 500, 150, ["aashirvaad", "ashirwad", "aashirvaad atta"]),
    ("TS1K", "Tata Salt 1 kg", "salt", "tata salt", 1, 25, 28, 1500, ["tata namak", "namak", "tata salt"]),
    ("SU1K", "Sugar 1 kg", "sugar", "sugar", 1, 25, 45, 1000, ["cheeni", "chini", "shakkar", "sugar"]),
    ("TD1KD", "Toor Dal 1 kg", "dal", "toor dal", 1, 25, 150, 500, ["toor dal", "arhar dal", "arhar"]),
    ("CG100", "Colgate 100 g", "toothpaste", "colgate", 1, 48, 55, 1200, ["colgate"]),
    ("CG200", "Colgate 200 g", "toothpaste", "colgate", 2, 24, 105, 600, ["colgate"]),
    ("VM200", "Vim Bar 200 g", "dishwash", "vim", 1, 48, 20, 2000, ["vim", "vim bar"]),
    ("HP500", "Harpic 500 ml", "cleaner", "harpic", 1, 24, 95, 500, ["harpic"]),
    ("CP180", "Clinic Plus 180 ml", "shampoo", "clinic plus", 1, 24, 110, 400, ["clinic plus"]),
    ("KK90", "Kurkure 90 g", "snacks", "kurkure", 1, 60, 20, 1200, ["kurkure"]),
    ("LY52", "Lays 52 g", "snacks", "lays", 1, 60, 20, 1200, ["lays", "lays chips"]),
    ("HB200", "Haldiram Bhujia 200 g", "snacks", "haldiram", 1, 30, 55, 700, ["bhujia", "haldiram"]),
    ("AB500", "Amul Butter 500 g", "dairy", "amul", 1, 20, 275, 200, ["amul butter", "makhan"]),
    ("DL250", "Dettol Liquid 250 ml", "antiseptic", "dettol liquid", 1, 24, 120, 400, ["dettol liquid"]),
    ("GK45", "Good Knight Refill", "repellent", "good knight", 1, 48, 85, 600, ["good knight", "machhar wala"]),
    ("EG100", "Everest Garam Masala 100 g", "masala", "everest", 1, 40, 80, 500, ["garam masala", "everest"]),
]

RETAILERS = [
    {"id": "r1", "owner_name": "Ramesh Yadav", "area": "Sadar Bazaar", "overdue": 0, "salesperson": "meena", "last_order_days": 9, "every_days": 7, "name": "Ramesh Kirana Store", "phone": "", "limit": 60000, "outstanding": 18000,
     "last": [["LB125", 5, "carton"], ["SE1K", 2, "packet"], ["FS1L", 10, "dabba"], ["PG80", 2, "carton"], ["MG70", 2, "carton"]]},
    {"id": "r2", "owner_name": "Anil Gupta", "area": "Station Road", "overdue": 14500, "salesperson": "meena", "last_order_days": 4, "every_days": 5, "name": "Gupta General Store", "phone": "", "limit": 40000, "outstanding": 36500,
     "last": [["LX100", 2, "carton"], ["SE500", 6, "packet"], ["SG1L", 6, "dabba"]]},
    {"id": "r3", "owner_name": "Kiran Patel", "area": "Gandhi Nagar", "overdue": 6000, "last_order_days": 12, "every_days": 10, "name": "Patel Provision", "phone": "", "limit": 80000, "outstanding": 22000,
     "last": [["AA5K", 10, "packet"], ["TT250", 1, "carton"], ["GD100", 2, "carton"]]},
    {"id": "r4", "owner_name": "Salim Khan", "area": "Old Market", "overdue": 0, "last_order_days": 3, "every_days": 7, "name": "Khan Traders", "phone": "", "limit": 50000, "outstanding": 9000,
     "last": [["RN250", 2, "carton"], ["WH1K", 6, "packet"], ["VM200", 1, "carton"]]},
    {"id": "r5", "owner_name": "Lakshmi Devi", "area": "Ram Nagar", "overdue": 4500, "salesperson": "meena", "last_order_days": 15, "every_days": 7, "name": "Devi Stores", "phone": "", "limit": 30000, "outstanding": 12500,
     "last": [["PG250", 1, "carton"], ["MG280", 1, "carton"], ["RL250", 10, "packet"]]},
    {"id": "r6", "owner_name": "Murugan S", "area": "T. Nagar", "overdue": 0, "salesperson": "meena", "last_order_days": 8, "every_days": 6, "name": "Murugan Stores", "phone": "", "limit": 45000, "outstanding": 8000, "lang": "ta",
     "last": [["LB125", 3, "carton"], ["TS1K", 2, "carton"], ["SU1K", 1, "carton"], ["BR100", 10, "packet"]]},
]


def product_docs():
    keys = ("sku", "name", "cat", "brand", "rank", "per_carton", "price", "stock", "aliases")
    return [dict(zip(keys, row, strict=True)) for row in PRODUCTS]


# One sample trade scheme, to show how distributors and brands can lift order value.
SCHEMES = [{"sku": "LB125", "unit": "carton", "buy": 10, "free": 1}]
