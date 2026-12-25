"""Keurt GPX tegen het officiële schema (GPX 1.1 + Garmin TrackPointExtension v2). Bestandsnaam als argument."""
import os, sys
from lxml import etree
S = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'schema')
P = etree.XMLParser(resolve_entities=False, no_network=True)
doc = etree.parse(sys.argv[1], P)
a = etree.XMLSchema(etree.parse(os.path.join(S, 'gpx.xsd'), P)); a.assertValid(doc)
b = etree.XMLSchema(etree.parse(os.path.join(S, 'tpx2.xsd'), P))
n = 0
for e in doc.iter('{http://www.garmin.com/xmlschemas/TrackPointExtension/v2}TrackPointExtension'):
    b.assertValid(etree.ElementTree(e)); n += 1
    if n >= 200: break
print('geldig', n)
