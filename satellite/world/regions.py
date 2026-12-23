"""Regional settings, grouped by factor so that each group can be swapped alone.

Reflectances are linear (red, green, blue). SOURCED values name their source. SEEN values
were set by eye against real tiles of the lab's kilns; they still have to be measured.
Everything else is ASSUMED.
"""
PLACE = {"punjab": ("Punjab", 30.9, 75.8), "bengal": ("West Bengal", 22.7, 88.6)}

# SOURCED: arXiv 2412.04065. Mid-December to mid-June (Punjab), mid-November to mid-May (West Bengal)
FIRING = {"punjab": (1215, 615), "bengal": (1115, 515)}
# SOURCED: arXiv 2406.10723. Zigzag share of detected kilns, 2045 of 2327 and 1626 of 2291
ZIGZAG_SHARE = {"punjab": 0.879, "bengal": 0.710}


def season_of(day):
    m = int(day[5:7])
    return ("winter" if m in (12, 1, 2) else "spring" if m <= 4 else "premonsoon" if m <= 6 else "monsoon" if m <= 9 else "postmonsoon")


def is_firing(region, day):
    v, (a, b) = int(day[5:7]) * 100 + int(day[8:10]), FIRING[region]
    return v >= a or v <= b


# SEEN: orange dust round the kiln, pale sandy yards in the north, greyer silt in the delta
SOIL = {
    "punjab": dict(field=(.255, .190, .120), yard=(.400, .300, .185), wet=(.120, .088, .058), dust=(.420, .222, .130),
                   fired=(.350, .148, .084), green=(.200, .140, .085), ash=(.330, .215, .145), bank=(.340, .205, .125), water=(.075, .085, .055)),
    "bengal": dict(field=(.185, .155, .110), yard=(.315, .262, .185), wet=(.085, .074, .056), dust=(.310, .165, .096),
                   fired=(.305, .122, .070), green=(.170, .142, .102), ash=(.255, .150, .100), bank=(.262, .142, .088), water=(.060, .078, .058)),
}

# SEEN: broad brown bands on pale strips in the north; dense fine stripes beside the kiln in the delta
YARD = {
    "punjab": dict(style="north", pitch=(4.2, 6.2), band=(1.5, 2.6), blocks=2, mounds=1, pits=2, shed=.25, tarp=.06),
    "bengal": dict(style="delta", pitch=(2.2, 2.8), band=(.45, .9), blocks=4, mounds=4, pits=1, shed=.75, tarp=.12),
}

FIELDS = {
    "punjab": dict(cell=134, parcel=3400, irregular=.05, bund=.7, crops=dict(
        winter=dict(wheat=6, young=1.6, mustard=.4, cane=1.0, fallow=1.0, ploughed=.7), spring=dict(ripe=5, wheat=1.6, stubble=2, cane=.8, fallow=1),
        premonsoon=dict(stubble=2, ploughed=4, paddy=2, fallow=2, cane=.8), monsoon=dict(rice=8, cane=1, weeds=.5), postmonsoon=dict(ripe=1, stubble=3, ploughed=3, young=2))),
    "bengal": dict(cell=170, parcel=1300, irregular=.6, bund=.6, crops=dict(
        winter=dict(paddy=3, rice=2.4, young=1.4, mustard=.5, fallow=2, ploughed=1, weeds=1.2), spring=dict(rice=6, fallow=1, jute=.8, weeds=1),
        premonsoon=dict(stubble=2, jute=3, ploughed=1.4, fallow=1.4, weeds=1.2), monsoon=dict(rice=4.5, paddy=3, jute=1.2, weeds=1.4), postmonsoon=dict(rice=4, ripe=3, weeds=1, fallow=.6))),
}

# Leaf colour, cover, wetness, row spacing (m), unevenness, canopy height (m)
CROPS = dict(
    wheat=((.030, .062, .022), .96, .4, 0, .16, .35), young=((.048, .082, .030), .70, .5, .0, .30, .15), ripe=((.30, .225, .105), .96, 0, 0, .10, .7),
    stubble=((.33, .26, .155), .75, 0, 4.0, .18, .08), mustard=((.105, .118, .034), .92, .3, 0, .2, .9), cane=((.040, .072, .028), .93, .3, 1.4, .3, 2.3),
    rice=((.036, .070, .022), .97, 1, 0, .14, .5), paddy=((.042, .082, .028), .42, 1.5, 0, .34, .15), fallow=((.15, .135, .065), .35, 0, 0, .34, .05),
    ploughed=((.10, .09, .05), .04, .45, 1.1, .2, .06), jute=((.030, .066, .020), .95, .5, 0, .14, 1.8), weeds=((.055, .080, .030), .78, .3, 0, .45, .3))

CLUTTER = {
    "punjab": dict(hamlets=1.6, houses=40, house=10.5, tin=.12, grove=.25, ponds=1, plantations=5, singles=120, river=0, species=dict(broad=.55, tall=.45, palm=0)),
    "bengal": dict(hamlets=8, houses=34, house=7.2, tin=.6, grove=1.0, ponds=26, plantations=0, singles=260, river=0, species=dict(broad=.74, tall=.06, palm=.20)),
}

# ASSUMED aerosol load, 0 clear to 1 dense
HAZE = {"punjab": dict(winter=.45, spring=.22, premonsoon=.4, monsoon=.25, postmonsoon=.7), "bengal": dict(winter=.45, spring=.4, premonsoon=.35, monsoon=.3, postmonsoon=.4)}
