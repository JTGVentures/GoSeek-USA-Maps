#!/usr/bin/env python3
"""Builds the website pages in site/ so every page shares one header and footer.
Run from the repo root:  python3 tools/build-site.py
The pages are plain HTML files. Vercel serves the site/ folder as it is.

Pages: index (GoSeek Maps: every feature of the app), gps (the GPS receiver shop page), security (Security and Reliability:
the maps and the receiver as one system), checkout, whats-new, download.
The download link, version, and the receiver's price and checkout link are set in site/config.js."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', 'site')

# Three tabs: the app (the home page, with every feature on it), the receiver, and the page that sells the two together.
NAV = [('./', 'GoSeek Maps'), ('gps', 'GPS receiver'), ('security', 'Security and Reliability')]

# Small line icons, 24 by 24.
ICON = {
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'search': '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    'route': '<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/>',
    'pencil': '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    'ruler': '<path d="M21.3 15.3 8.7 2.7a1 1 0 0 0-1.4 0L2.7 7.3a1 1 0 0 0 0 1.4l12.6 12.6a1 1 0 0 0 1.4 0l4.6-4.6a1 1 0 0 0 0-1.4Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
    'lock': '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'shield': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    'bolt': '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    'cart': '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    'map': '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z"/><path d="M9 3v15"/><path d="M15 6v15"/>',
    'pin': '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    'offline': '<path d="m1 1 22 22"/><path d="M16.7 11.1a11 11 0 0 1 2.3 1.5"/><path d="M5 12.6a11 11 0 0 1 5.2-2.8"/><path d="M10.7 5.1A16 16 0 0 1 22.6 9"/><path d="M1.4 9a16 16 0 0 1 4.8-2.9"/><path d="M8.5 16.1a6 6 0 0 1 7 0"/><path d="M12 20h.01"/>',
    'printer': '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    'locate': '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="M2 12h2"/><path d="M20 12h2"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    'refresh': '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
    'satellite': '<path d="m13 7 4 4"/><path d="m9.5 3.5 4 4-5 5-4-4Z"/><path d="m16.5 10.5 4 4-5 5-4-4Z"/><path d="M4 16a4 4 0 0 0 4 4"/>',
    'minus': '<path d="M5 12h14"/>', 'plus': '<path d="M12 5v14"/><path d="M5 12h14"/>',
}


def icon(name, cls='ic'):
    return f'<svg class="{cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICON[name]}</svg>'


def win(name, alt, lazy=True, cls=''):
    """A screenshot of the app in a window frame."""
    return (f'<figure class="win {cls}"><div class="win-bar" aria-hidden="true"><i></i><i></i><i></i><span>GoSeek Offline Maps</span></div>'
            f'<img {"loading=\"lazy\" " if lazy else ""}src="img/{name}.webp" width="1600" height="1000" alt="{alt}"></figure>')


def ul(*items):
    return '<ul class="ticks">' + ''.join(f'<li>{icon("check")}<span>{i}</span></li>' for i in items) + '</ul>'


def show(title, body, media, kind='white', flip=False, anchor='', eyebrow=''):
    """One feature row: words on one side, a picture on the other."""
    return f'''
  <section class="band {kind}"{f' id="{anchor}"' if anchor else ''}>
    <div class="wrap show{" flip" if flip else ""}">
      <div class="show-txt">
        {f'<p class="eyebrow">{eyebrow}</p>' if eyebrow else ''}
        <h2>{title}</h2>
        {body}
      </div>
      <div class="show-media">{media}</div>
    </div>
  </section>'''


def page_head(title, lead, extra=''):
    return f'''
  <section class="page-head">
    <div class="wrap">
      <h1>{title}</h1>
      <p class="lead">{lead}</p>
      {extra}
    </div>
  </section>'''


def faq(title, *qa):
    return f'''
  <section class="band white">
    <div class="wrap narrow">
      <h2>{title}</h2>
      <div class="faq">''' + ''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q, a in qa) + '''</div>
    </div>
  </section>'''


DOWNLOAD_BAND = '''
  <section class="cta-band">
    <div class="wrap">
      <h2>Maps that work when nothing else does</h2>
      <p>One installer for Windows 10 and 11. No account to create.</p>
      <div class="cta-row center">
        <a class="btn big onblue" href="download" data-download>''' + icon('download') + '''Download for Windows</a>
        <a class="btn big line" href="gps">See the GPS receiver</a>
      </div>
      <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>
    </div>
  </section>'''

PAGES = {}

# ---------------------------------------------------------------- home
CARDS = [
    ('offline', 'Secure offline maps', 'Every road, town and label is read from files on your own drive. Storms, outages and dead zones do not matter.', '#maps'),
    ('route', 'Offline directions', 'Turn-by-turn driving, biking and walking directions, with the time and distance, worked out on your computer.', '#routes'),
    ('map', 'Built-in routes', 'Fastest, mainly highways, back roads or the less traveled way. Each one is drawn on the map with its time.', '#routes'),
    ('pencil', 'Create your own route', 'Draw the line yourself, on or off the road, or use Adjust route to bend any stretch of a road route.', '#own-route'),
    ('printer', 'Save and export routes', 'Keep routes on the map, print turn-by-turn directions, or hand someone a clean map page.', '#export'),
    ('ruler', 'Measure distance', 'Click points on the map for the length of each stretch and the total. Two points also give the bearing.', '#measure'),
    ('search', 'Search and locate', 'Street addresses, towns, ZIP codes and coordinates, found with no internet.', '#search'),
    ('locate', 'Temporary GPS', 'Your position is off until you turn it on with your own password, by Wi-Fi or a USB GPS stick. It turns itself off.', '#location'),
    ('bolt', 'Simple and fast', 'Nothing waits on a server, so the map answers the moment you touch it. Every button says what it does.', '#simple'),
]

PAGES['index'] = dict(
    title='GoSeek Offline Maps: secure offline maps of the United States',
    desc='Secure offline maps for Windows. Directions, search, your own routes and a password-locked GPS, all on your own computer with no signal needed.',
    body=f'''
  <section class="hero">
    <div class="dots a" aria-hidden="true"></div>
    <div class="wrap hero-in">
      <div class="hero-txt">
        <p class="pill"><i></i>Secure offline maps for Windows</p>
        <h1>The whole country on your laptop. No signal needed.</h1>
        <p class="sub">GoSeek Offline Maps keeps working when the internet does not. Directions, search, your pins and your routes all live on your computer and nowhere else.</p>
        <div class="cta-row">
          <a class="btn big" href="download" data-download>{icon('download')}Download for Windows</a>
          <a class="btn big ghost" href="gps">See the GPS receiver</a>
        </div>
        <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>
        <ul class="trust"><li>{icon('check')}No account</li><li>{icon('check')}No tracking</li><li>{icon('check')}Works offline</li></ul>
      </div>
      <div class="hero-media">
        {win('directions', 'GoSeek Offline Maps showing directions between two addresses in Albany, New York, with three ways to go drawn on the map, each with its time.', lazy=False)}
        <div class="chip one"><b class="go">{icon('offline')}</b><div>Offline<small>The map is not using the internet</small></div></div>
        <div class="chip two"><b class="blue">{icon('lock')}</b><div>Location is off<small>Until you turn it on with your password</small></div></div>
      </div>
    </div>
  </section>

  <section class="stats" aria-label="At a glance">
    <div class="wrap stats-in">
      <div><b>50 states</b><span>plus DC, Puerto Rico and the U.S. Virgin Islands, at street level</span></div>
      <div><b>33,791</b><span>ZIP code areas built in</span></div>
      <div><b>0</b><span>internet requests from the map window</span></div>
      <div><b>$0</b><span>free to download, no account</span></div>
    </div>
  </section>

  <section class="band white" id="features">
    <div class="wrap">
      <div class="sec-head">
        <h2>Everything you plan with, in one place</h2>
        <p class="sec-sub">Maps, routes and location are all built in. There is nothing extra to install and nothing to sign up for.</p>
      </div>
      <div class="cards">''' + ''.join(f'<a class="card" href="{href}"><b>{icon(ic)}</b><h3>{t}</h3><p>{p}</p></a>' for ic, t, p, href in CARDS) + '''</div>
    </div>
  </section>
''' + show(
        'The whole United States, down to your street',
        '<p class="sec-sub">Zoom out and the map is a globe with natural terrain. Zoom in and it becomes roads and towns, then streets, buildings and businesses.</p>' + ul(
            'A starter map of the whole country comes with the app',
            'Street-level maps for all 50 states, DC, Puerto Rico and the U.S. Virgin Islands',
            'Download one state or the whole country, with the size shown first',
            'One button updates your maps, and each map shows the day you downloaded it',
            'Dark for the night and light for the day, with N, E, S and W on the edges'),
        win('street', 'A street-level map of Albany, New York, with named streets, parks and saved pins for a rally point, water, fuel and a clinic.') + '<figure class="inset">' + '<img loading="lazy" src="img/terrain.webp" width="1600" height="1000" alt="The United States shown with natural terrain colors, state lines, interstates and major cities."></figure>',
        kind='tint', anchor='maps', eyebrow='Maps') + show(
        'Search and locate, with no internet',
        '<p class="sec-sub">Type a place and results appear as you type. Search reads the maps on your computer, so it works anywhere the laptop does.</p>' + ul(
            'Street addresses with house numbers',
            'Towns, cities and ZIP codes',
            'Click any spot to see its address and ZIP code',
            'Coordinates in decimal, degrees or USNG / MGRS grid',
            'Your own pins and routes, by name or by a word in the note'),
        win('search', 'Typing a house number and street in the search bar shows the matching address with its town and ZIP code.') + '<figure class="inset">' + '<img loading="lazy" src="img/zip.webp" width="1600" height="1000" alt="A dropped pin with a card showing the nearest address, its ZIP code and its coordinates."></figure>',
        flip=True, anchor='search', eyebrow='Search') + show(
        'Offline directions that follow the roads',
        '<p class="sec-sub">Type or click your start and finish. The route follows the roads, with the drive time, the distance, an arrival time and turn-by-turn steps.</p>'
        '<div class="courses"><span>Fastest</span><span>Mainly highways</span><span>Back roads</span><span>Less traveled</span><span>Draw my own</span></div>' + ul(
            'Driving, biking and walking',
            'Other ways to go drawn on the map, each with its time',
            'Add stops from the panel or by right-clicking the map, in any order',
            'Start from an address, a click, one of your pins or your own location') +
        '<p class="note">Directions are worked out on your computer from the map you downloaded. There is no live traffic and there are no closures or turn restrictions, so check the route against the road in front of you.</p>',
        win('steps', 'Directions for a route in Albany with one stop, showing the time, the distance and the list of turn-by-turn steps with street names.'),
        kind='navy', anchor='routes', eyebrow='Routes') + show(
        'Create your own route',
        '<p class="sec-sub">Take the route the app suggests and make it yours, or draw the whole thing by hand.</p>' + ul(
            'Adjust route lets you send any one stretch down a road of your choice, then tucks the tools away again',
            'Draw my own lets you shape the line point by point, on or off the road',
            'Reorder stops, reverse the route, and pick a color for the line',
            'Double-click a bend to remove it'),
        win('route', 'A route in Albany with a start, one stop and a finish, with the time for each way to go.') + '<figure class="inset">' + '<img loading="lazy" src="img/draw.webp" width="1600" height="1000" alt="The same route with the Draw my own course picked, shown as straight lines between points."></figure>',
        flip=True, anchor='own-route', eyebrow='Your own route') + f'''
  <section class="band tint" id="export">
    <div class="wrap show">
      <div class="show-txt">
        <p class="eyebrow">Save and export</p>
        <h2>Save it, print it, hand it to someone</h2>
        <p class="sec-sub">Saved routes stay on the map and in your Saved list. Open any route and press Export to take it with you.</p>
        <ul class="feat">
          <li><b>{icon('printer')}</b><div><h3>Turn-by-turn PDF</h3><p>Every turn in order, with street names, distances and coordinates, ready to print.</p></div></li>
          <li><b>{icon('map')}</b><div><h3>A clean map page</h3><p>The map with your route fills the page. Only small compass letters sit on its edges, and dark maps print in light colors.</p></div></li>
          <li><b>{icon('route')}</b><div><h3>GPX file</h3><p>Load the route into a GPS unit or another map app, or bring it back later.</p></div></li>
        </ul>
      </div>
      <div class="show-media papers">
        <img class="paper back" loading="lazy" src="img/directions-pdf.webp" width="1080" height="1400" alt="A printed page of turn-by-turn directions with a table of steps, distances and coordinates.">
        <img class="paper front" loading="lazy" src="img/print.webp" width="1400" height="1030" alt="A printed landscape page showing a route on a light map under the GoSeek heading, with the route name, distance and time.">
      </div>
    </div>
  </section>
''' + show(
        'Capture any part of the map',
        '<p class="sec-sub">Press Capture and the screen dims. Drag a box around the part you want, or use a portrait or landscape page frame and move the map under it.</p>' + ul(
            'Save as a PDF to print, or as a picture',
            'Panels and buttons are left out. Your pins, routes and the compass letters stay',
            'Light colors for paper, so prints stay readable and save ink'),
        win('capture', 'The Capture bar at the top of a dimmed map, with a bright box marking the part to save.'),
        flip=True, anchor='capture', eyebrow='Capture') + show(
        'Measure distance',
        '<p class="sec-sub">Press Measure and click points on the map. You get the length of each stretch and the running total, in miles or kilometers. Two points also give the bearing.</p>' + ul(
            'Works anywhere on the map, on or off the road',
            'Save the path as a route, exactly as you measured it',
            'Done asks before it clears anything, so a measurement is never lost by accident'),
        win('measure', 'The measure tool showing two stretches across the Colorado mountains with their distances and the total at the bottom of the map.'),
        kind='tint', anchor='measure', eyebrow='Measure') + show(
        'Pins that hold what you need to remember',
        '<p class="sec-sub">Mark water, fuel, camps, caches, rally points and hazards. Add notes and photos to any pin, and group pins into collections you can show or hide.</p>' + ul(
            '40 clear icons and 10 colors',
            'Notes and photos on every pin',
            'Import and export GPX for GPS units and phones'),
        win('place', 'A saved place card for a cabin with an icon picker, a collection, notes and three photos.'),
        flip=True, anchor='pins', eyebrow='Pins') + f'''
  <section class="band navy" id="location">
    <div class="wrap">
      <div class="show">
        <div class="show-txt">
          <p class="eyebrow">Location and GPS</p>
          <h2>Your location, on your terms</h2>
          <p class="sec-sub">Most map apps follow you all the time. This one does the opposite. Find my location stays off until you turn it on with your own password, and then it turns itself off again.</p>
          <ul class="feat">
            <li><b>{icon('lock')}</b><div><h3>Locked behind your password</h3><p>The password does one thing: it turns location on. A printed recovery code is the only way back in if you forget it.</p></div></li>
            <li><b>{icon('clock')}</b><div><h3>Temporary by design</h3><p>15 minutes, 1 hour, 4 hours, your own time, or until you turn it off. It also stops when the app closes or the computer locks or sleeps.</p></div></li>
            <li><b>{icon('satellite')}</b><div><h3>Wi-Fi or a USB GPS stick</h3><p>You choose each time. A USB GPS receiver needs no internet and sends nothing anywhere.</p></div></li>
          </ul>
        </div>
        <div class="show-media">{win('location-choose', 'The Turn on location box with a choice of USB GPS receiver or Wi-Fi, how long to keep it on, and the password.')}</div>
      </div>

      <div class="promo">
        <img loading="lazy" src="img/receiver-pair.webp" width="1600" height="1200" alt="Design preview of the two GoSeek GPS receiver styles side by side: a USB stick, and a round puck on a USB cable.">
        <div>
          <p class="tag" data-receiver-status>Coming soon</p>
          <h3>The GoSeek GPS receiver</h3>
          <p>A USB GPS receiver for GoSeek Offline Maps, as a puck on a cable or a pocket stick. Plug it in, turn location on, and the dot appears on the map with no internet at all.</p>
          <div class="cta-row">
            <a class="btn onblue" href="gps">{icon('cart')}Shop the receiver</a>
            <a class="btn line" href="gps#how">How it works</a>
          </div>
        </div>
      </div>
    </div>
  </section>
''' + show(
        'Secure by design, and you can check',
        '<p class="sec-sub">The app goes online for maps only, and only when you ask: to check a size, download a map or update one. It sends nothing about you or your places.</p>' + ul(
            'The map window cannot make internet requests',
            'The app never accepts incoming connections',
            'Your data sits in one folder you can back up or delete',
            'A light on the map shows green Offline, or red while location is on') +
        '<p><a class="more" href="security">See how the maps and the GPS receiver work as one closed system</a></p>',
        win('privacy', 'The Privacy page in Settings explaining that the map never goes online and nothing can connect in.'),
        anchor='secure', eyebrow='Security and Reliability') + f'''
  <section class="band tint" id="simple">
    <div class="wrap">
      <div class="sec-head">
        <h2>Simple to use. Fast every time.</h2>
        <p class="sec-sub">Built so anyone can pick it up, and so it never keeps you waiting.</p>
      </div>
      <div class="trio">
        <div><b>{icon('bolt')}</b><h3>Nothing waits on a server</h3><p>The map, search and directions all run on your own computer, so they answer right away.</p></div>
        <div><b>{icon('pin')}</b><h3>Every button explains itself</h3><p>Rest the mouse on anything and a short tip says what it does. The GoSeek Map Guide, with pictures and a quick start, is built in.</p></div>
        <div><b>{icon('refresh')}</b><h3>Set up once</h3><p>Pick your maps, let them download, and you are done. Pause and resume any time. Update with one button when you choose.</p></div>
      </div>
    </div>
  </section>
{DOWNLOAD_BAND}''' + faq('Questions',
        ('Which places does it cover?', 'Street-level maps, directions and address search cover the United States: all 50 states, DC, Puerto Rico and the U.S. Virgin Islands. Zoomed out, you can still see the whole globe with countries, cities and terrain.'),
        ('Does it need the internet at all?', 'Only to download the app and the maps you choose. After that you can stay offline for good. Updating maps later is up to you. Finding your location by Wi-Fi is also up to you, and uses the internet while it is on.'),
        ('Do I need the GPS receiver?', 'No. Maps, search, directions and everything else work without it. A receiver only adds your own position on the map, with no internet. The app also works with a standard USB GPS receiver you already own.'),
        ('Is there live traffic, or business hours and reviews?', 'No. Those need a constant internet connection, which is the opposite of what this app is for.'),
        ('Will it run on a Mac, on Linux or on a phone?', 'Windows comes first. Mac and Linux versions are planned after the Windows version is finished.')))

# ---------------------------------------------------------------- GPS receiver (shop page)
PAGES['gps'] = dict(
    title='GoSeek GPS receiver | GoSeek Offline Maps',
    desc='A USB GPS receiver for GoSeek Offline Maps, as a puck on a USB cable or a pocket stick. Plug it in, turn location on, and see your position on the map with no internet.',
    body=f'''
  <section class="shop">
    <div class="wrap shop-in">
      <div class="gallery" data-gallery>
        <figure class="stage"><img data-stage src="img/receiver-puck.webp" width="1600" height="1200" alt="Design preview of the GoSeek GPS receiver as a round puck on a USB cable, dark blue with the GoSeek shield and name on it."></figure>
        <div class="thumbs">
          <button type="button" aria-pressed="true" data-for="puck" data-src="img/receiver-puck.webp" data-alt="Design preview of the GoSeek GPS receiver as a round puck on a USB cable, dark blue with the GoSeek shield and name on it."><img src="img/receiver-puck.webp" width="1600" height="1200" alt="The puck on a cable"></button>
          <button type="button" aria-pressed="false" data-for="stick" data-src="img/receiver-front.webp" data-alt="Design preview of the GoSeek GPS receiver as a USB stick, dark blue with the GoSeek shield and name on it."><img loading="lazy" src="img/receiver-front.webp" width="1600" height="1200" alt="The USB stick"></button>
          <button type="button" aria-pressed="false" data-src="img/receiver-pair.webp" data-alt="Design preview of the two GoSeek GPS receiver styles side by side: a USB stick, and a round puck on a USB cable."><img loading="lazy" src="img/receiver-pair.webp" width="1600" height="1200" alt="Both styles side by side"></button>
          <button type="button" aria-pressed="false" data-src="img/receiver-laptop.webp" data-alt="A laptop showing GoSeek Offline Maps with a blue location dot, and the GoSeek GPS receiver beside it."><img loading="lazy" src="img/receiver-laptop.webp" width="1600" height="1200" alt="The receiver beside a laptop running the app"></button>
          <button type="button" aria-pressed="false" data-src="img/receiver-box.webp" data-alt="Design preview of the GoSeek GPS receiver box next to the receiver."><img loading="lazy" src="img/receiver-box.webp" width="1600" height="1200" alt="The box"></button>
          <button type="button" aria-pressed="false" data-src="img/location.webp" data-alt="GoSeek Offline Maps with location on from a USB GPS receiver, showing nine satellites and the speed."><img loading="lazy" src="img/location.webp" width="1600" height="1000" alt="The app with location on from a USB GPS receiver"></button>
        </div>
        <p class="fine">Design previews. The finished receivers may look different.</p>
      </div>

      <div class="buy">
        <p class="tag light" data-receiver-status>Coming soon</p>
        <h1>GoSeek GPS receiver</h1>
        <p class="lead">A USB GPS receiver for GoSeek Offline Maps, in two styles. Plug it in, turn location on, and your position appears on the map with no internet at all.</p>
        <p class="price" data-price>Price announced at launch</p>
        {ul('Works with no internet and no cell signal',
            'Only listens to satellites. Nothing is sent anywhere',
            'Still locked behind your location password, and still turns itself off',
            'Shows your speed and the number of satellites as you move')}
        <div class="styles" data-styles role="group" aria-label="Choose your style">
          <p class="styles-h">Choose your style</p>
          <button type="button" data-style="puck" aria-pressed="true"><img src="img/receiver-puck.webp" width="1600" height="1200" alt=""><span><b>Puck on a cable</b><small>On a USB cable. Sits where it can see the sky</small></span></button>
          <button type="button" data-style="stick" aria-pressed="false"><img loading="lazy" src="img/receiver-front.webp" width="1600" height="1200" alt=""><span><b>USB stick</b><small>Plugs straight into a USB port</small></span></button>
        </div>
        <div class="buy-row">
          <div class="qty" data-qty><button type="button" data-step="-1" aria-label="One fewer">{icon('minus')}</button><input type="text" inputmode="numeric" value="1" aria-label="Quantity"><button type="button" data-step="1" aria-label="One more">{icon('plus')}</button></div>
          <button type="button" class="btn big" data-add>{icon('cart')}Add to cart</button>
        </div>
        <p class="fine" data-receiver-note>Not on sale yet. You can add it to your cart and see your order now. Payment opens when the receiver is ready to ship.</p>
        <ul class="assure">
          <li>{icon('shield')}<span>Payment is taken on a secure page run by the payment provider. This site never asks for your card number.</span></li>
          <li>{icon('download')}<span>The app is a separate free download. <a href="download">Get GoSeek Offline Maps</a></span></li>
        </ul>
      </div>
    </div>
  </section>

  <section class="band tint" id="how">
    <div class="wrap">
      <div class="sec-head"><h2>Three steps to your position</h2><p class="sec-sub">There is no account. Some receivers need a driver from their maker.</p></div>
      <ol class="steps">
        <li><h3>Plug it in</h3><p>Put the receiver in a USB port and give it a clear view of the sky. The first fix can take a minute or two.</p></li>
        <li><h3>Turn on location</h3><p>Press the location button, pick USB GPS receiver, choose how long to stay on, and type your password.</p></li>
        <li><h3>See yourself on the map</h3><p>A blue dot shows where you are and follows you as you move, with your speed and the satellite count.</p></li>
      </ol>
    </div>
  </section>
''' + show(
        'Made for the map that never goes online',
        '<p class="sec-sub">GoSeek Offline Maps reads your position straight from the receiver. The position is shown on the map and is never written to a file or sent anywhere by the app.</p>' + ul(
            'Directions can start from where you are',
            'The map follows you until you drag it away',
            'One button turns location off right away',
            'A red light on the map shows that location is on'),
        win('location-on', 'A street map of Albany, New York, with a blue dot for your position and a box that says location is on, using a USB GPS receiver with nine satellites.'),
        anchor='in-app') + '''
  <section class="band navy">
    <div class="wrap">
      <div class="sec-head"><h2>Why a GPS receiver, when Wi-Fi can find you?</h2><p class="sec-sub">Both work in the app, and you choose each time. They are not the same.</p></div>
      <div class="compare">
        <table>
          <thead><tr><th></th><th>USB GPS receiver</th><th>Wi-Fi location</th></tr></thead>
          <tbody>
            <tr><th>Needs the internet</th><td>No</td><td>Yes</td></tr>
            <tr><th>What leaves your computer</th><td>Nothing</td><td>Windows sends the list of nearby networks to Microsoft</td></tr>
            <tr><th>Where it works</th><td>Anywhere with a view of the sky</td><td>Near networks Windows knows about</td></tr>
            <tr><th>Follows you as you move</th><td>Yes, with speed and satellite count</td><td>A fresh position about once a minute</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="band white">
    <div class="wrap narrow">
      <div class="notice" id="today">
        <h2>Use location today</h2>
        <p>You do not have to wait for the GoSeek receiver. The app already works with a standard USB GPS receiver, the kind that Windows shows as a COM port and that sends GPS text (called NMEA). Most USB GPS receivers work this way.</p>
        <h3>The receiver we tested with</h3>
        <p><b>GlobalSat BU-353N5.</b> A USB GPS receiver on a cable, with a magnetic base. Its maker lists:</p>
        ''' + ul('GPS, GLONASS, Galileo and BeiDou satellites',
                 'Standard GPS text (NMEA) over USB, which is what the app reads',
                 'A status light: steady while searching, flashing once it has a position',
                 'Windows 10 and 11, with a driver from the maker') + '''
        <p>We tested this receiver with GoSeek Offline Maps on Windows and it worked. The GoSeek Map Guide inside the app has the setup steps.</p>
        <p class="fine">GoSeek is not connected with GlobalSat. BU-353N5 is a product of GlobalSat WorldCom Corporation. The pictures at the top of this page show the planned GoSeek designs, not this receiver.</p>
      </div>
    </div>
  </section>
''' + faq('Questions about the receiver',
        ('When can I buy it?', 'It is in development. This page will show the price and turn on checkout when it is ready to ship.'),
        ('What is the difference between the puck and the stick?', 'They do the same job in the app. The puck is on a USB cable, so it can sit where it has a clear view of the sky, such as by a window. The stick plugs straight into a USB port. Both are design previews, and the final hardware has not been chosen.'),
        ('Do I need it to use GoSeek Offline Maps?', 'No. Maps, search, directions, routes and printing all work without it. The receiver only adds your own position on the map.'),
        ('Can the receiver be used to track me?', 'A GPS receiver only listens to satellites. It has no way to send your position anywhere. The app shows the position on the map and does not save it.'),
        ('Will my own USB GPS receiver work?', 'Most do. The app reads standard GPS text (NMEA) from a COM port and finds the receiver by itself. A receiver made only for the Windows location sensor, with no COM port, will not work.'),
        ('Which receiver can I use right now?', 'We tested the app with the GlobalSat BU-353N5, a USB receiver sold by GPS dealers, and it worked. The setup steps are in the GoSeek Map Guide inside the app.'),
        ('Does it work on a Mac or a phone?', 'The app is for Windows 10 and 11 today, so that is where the receiver is supported.')) + DOWNLOAD_BAND)

# ---------------------------------------------------------------- checkout
PAGES['checkout'] = dict(
    title='Checkout | GoSeek Offline Maps',
    desc='Your order for the GoSeek GPS receiver.',
    body=f'''
  <section class="page-head slim">
    <div class="wrap">
      <h1>Checkout</h1>
      <p class="lead">Review your order for the GoSeek GPS receiver.</p>
    </div>
  </section>

  <section class="band white checkout">
    <div class="wrap">
      <p class="banner" data-presale>{icon('clock')}<span>The GoSeek GPS receiver is not on sale yet. You can build your order here. Payment opens when it is ready to ship.</span></p>
      <div class="co" data-checkout>
        <div class="co-main">
          <h2>Your order</h2>
          <div class="line-item" data-line>
            <img data-line-img src="img/receiver-puck.webp" width="1600" height="1200" alt="">
            <div class="li-txt"><h3>GoSeek GPS receiver</h3><p data-line-style>Puck on a cable, USB</p><a class="link" href="gps">Change style</a><button type="button" class="link" data-remove>Remove</button></div>
            <div class="qty" data-qty><button type="button" data-step="-1" aria-label="One fewer">{icon('minus')}</button><input type="text" inputmode="numeric" value="1" aria-label="Quantity"><button type="button" data-step="1" aria-label="One more">{icon('plus')}</button></div>
            <div class="li-price" data-line-total></div>
          </div>
          <div class="empty" data-empty hidden>
            <h3>Your cart is empty</h3>
            <p>Add the GoSeek GPS receiver to see your order here.</p>
            <a class="btn" href="gps">See the GPS receiver</a>
          </div>
          <div class="free-line">
            <img src="img/icon.png" width="44" height="44" alt="">
            <div><h3>GoSeek Offline Maps</h3><p>The app is a free download and is not part of this order.</p></div>
            <a class="btn small ghost" href="download">Download</a>
          </div>
        </div>
        <aside class="co-side" data-summary>
          <h2>Summary</h2>
          <dl>
            <div><dt>Receivers</dt><dd data-count>1</dd></div>
            <div><dt>Subtotal</dt><dd data-subtotal></dd></div>
            <div><dt>Shipping and tax</dt><dd>Worked out at payment</dd></div>
            <div class="total"><dt>Total</dt><dd data-total></dd></div>
          </dl>
          <a class="btn big block" href="#" data-pay aria-disabled="true">Payment opens at launch</a>
          <p class="fine" data-pay-note>Nothing is charged and nothing is sent from this page.</p>
          <ul class="assure">
            <li>{icon('shield')}<span>Payment is taken on a secure page run by the payment provider. This site never asks for your card number.</span></li>
            <li>{icon('lock')}<span>No account needed. Your cart is kept only in this browser.</span></li>
          </ul>
        </aside>
      </div>
    </div>
  </section>''')

# ---------------------------------------------------------------- security and reliability
# This page sells the whole system: the maps on your drive, the receiver that only listens, and the app that stays shut.
EVERYTHING = CARDS[:6] + [
    ('pin', 'Pins, notes and photos', 'Mark water, fuel, camps and rally points. Add notes and photos, and group pins into collections.', '#pins'),
    ('printer', 'Capture and print', 'Save any part of the map as a PDF or a picture, in light colors that print clean.', '#capture'),
] + CARDS[6:] + [
    ('folder', 'One folder holds it all', 'Pins, routes, notes and photos sit in one folder you choose. Back it up or carry it to another computer.', '#secure'),
]


def photo(name, alt):
    return f'<figure class="stage photo"><img loading="lazy" src="img/{name}.webp" width="1600" height="1200" alt="{alt}"></figure>'


PAGES['security'] = dict(
    title='Security and Reliability | GoSeek Offline Maps',
    desc='GoSeek Offline Maps and the GoSeek GPS receiver work as one closed system: maps on your own drive, a receiver that only listens, and an app that stays offline for as long as you need it.',
    body=page_head('Security and Reliability', 'A map of the whole country and a position on it that belong to you alone. The maps are on your drive, the GPS receiver only listens, and nothing in between depends on anyone else.', f'''
      <div class="cta-row">
        <a class="btn big" href="download" data-download>{icon('download')}Download for Windows</a>
        <a class="btn big ghost" href="gps">See the GPS receiver</a>
      </div>
      <ul class="trust"><li>{icon('check')}No account</li><li>{icon('check')}No tracking</li><li>{icon('check')}No internet needed</li><li>{icon('check')}No expiry date</li></ul>''') + show(
        'Two products that make one closed system',
        '<p class="sec-sub">GoSeek Offline Maps is the map. The GoSeek GPS receiver is your position on it. Together they do what a phone does, but without the traceable signal and with no one else involved.</p>' + ul(
            '<b>The maps are downloaded once.</b> Pick your states and every road, town and address is saved on your own drive',
            '<b>The receiver hears satellites.</b> It plugs into a USB port and has no way to send anything',
            '<b>The app joins them and stays shut.</b> Search, directions and your position are worked out on your computer') +
        '<p><a class="more" href="gps">Meet the GoSeek GPS receiver</a></p>',
        photo('receiver-laptop', 'Design preview of a laptop running GoSeek Offline Maps with a blue location dot on the map and the GoSeek GPS receiver beside it.'),
        anchor='system', eyebrow='The GoSeek system') + f'''
  <section class="band tint" id="why">
    <div class="wrap">
      <div class="sec-head"><h2>Why that is safer for you</h2><p class="sec-sub">Most map apps work by sending your searches, your routes and your position to a company. This one has nowhere to send them.</p></div>
      <div class="quad">
        <div><b>{icon('lock')}</b><h3>No account to break into</h3><p>There is no sign-up, no profile and no password kept on a server. Nobody can leak a record that was never made.</p></div>
        <div><b>{icon('pin')}</b><h3>No one sees where you go</h3><p>Every search, route, pin and note stays in one folder on your computer. The map window is blocked from the internet.</p></div>
        <div><b>{icon('offline')}</b><h3>No signal to depend on</h3><p>Storms, outages, dead zones and crowded networks do not matter. The map and your position need none of them.</p></div>
        <div><b>{icon('clock')}</b><h3>No date it stops working</h3><p>No license check, no forced update and no subscription. Installed with its maps, it runs for as long as the computer does.</p></div>
      </div>
    </div>
  </section>
''' + show(
        'Maps that live on your drive',
        '<p class="sec-sub">The app goes online for maps only, and only when you ask: to check a size, download a map or update one. After that, everything is read from your own computer.</p>' + ul(
            'Street level for all 50 states, with address, town, ZIP code and coordinate search',
            'Driving, biking and walking directions worked out on your computer',
            'The map window is blocked from making any internet request',
            'The app never listens for incoming connections',
            'A counter in Settings shows how many requests were blocked'),
        win('privacy', 'The Privacy page in Settings explaining that the map never goes online and nothing can connect in.'),
        anchor='security', eyebrow='The maps') + show(
        'Your position, with nothing sent',
        '<p class="sec-sub">A GPS receiver only listens. The app reads your position from it down the USB cable and shows it on the map. The position is never saved to a file and never sent anywhere.</p>' + ul(
            'Works with no internet and no cell signal, anywhere with a view of the sky',
            'Location stays off until you turn it on with your own password',
            'It turns itself off after the time you choose, and one button turns it off right away',
            'Directions can start from where you are, and the map follows you as you move') +
        '<p><a class="more" href="gps">See the GoSeek GPS receiver</a></p>',
        win('location-on', 'A street map of Albany, New York, with a blue dot for your position and a box that says location is on, using a USB GPS receiver with nine satellites.'),
        kind='tint', flip=True, anchor='position', eyebrow='The GPS receiver') + show(
        'You can always see what is on',
        '<p class="sec-sub">A light at the bottom left of the map tells you whether anything is using the internet. There is never a moment when you have to guess.</p>' + ul(
            '<b>Green, Offline.</b> Nothing is using the internet',
            '<b>Amber.</b> A map download you started is running',
            '<b>Red, Online.</b> Location is on through Wi-Fi, until you turn it off',
            '<b>Red, GPS on.</b> A USB GPS receiver is giving your position, with no internet'),
        win('online', 'A street map with a blue location dot. The light at the bottom left is red and says Online, and a box says location is on through Wi-Fi and turns off by itself in 15 minutes.'),
        anchor='light', eyebrow='Always in view') + f'''
  <section class="band tint">
    <div class="wrap">
      <div class="sec-head"><h2>Built to stay closed</h2><p class="sec-sub">What is under the hood, in plain words.</p></div>
      <div class="quad">
        <div><b>{icon('folder')}</b><h3>Your data is yours</h3><p>Pins, routes, notes and photos sit in one folder that you pick. Back it up, move it or delete it whenever you like.</p></div>
        <div><b>{icon('lock')}</b><h3>Location is locked</h3><p>Find my location needs your password every time, turns itself off, and is never written to a file.</p></div>
        <div><b>{icon('shield')}</b><h3>The window is sealed</h3><p>The part of the app that draws the map runs in a sandbox with no access to your files, camera, microphone or other programs.</p></div>
        <div><b>{icon('offline')}</b><h3>Nothing to hijack</h3><p>The app refuses to open outside pages or pop-ups, and the installed program cannot be started in a debugging mode.</p></div>
      </div>
    </div>
  </section>

  <section class="band navy" id="reliability">
    <div class="wrap">
      <div class="sec-head"><p class="eyebrow">Reliability</p><h2>Built to keep working</h2><p class="sec-sub">A map you plan around has to be there when you open it, this year and years from now.</p></div>
      <div class="six">
        <div><b>{icon('clock')}</b><h3>No expiry date</h3><p>There is no license check, no account and no forced update. Once it is installed with its maps, it runs with no internet for as long as the computer does.</p></div>
        <div><b>{icon('folder')}</b><h3>One folder to back up</h3><p>Everything you save is written to your data folder right away. Copy that folder to another drive and your places are safe.</p></div>
        <div><b>{icon('download')}</b><h3>Downloads that recover</h3><p>A map download can be paused and resumed. If the connection drops, the part already downloaded is kept.</p></div>
        <div><b>{icon('refresh')}</b><h3>Updates that cannot break the map</h3><p>A new map is saved beside the one you are using and swapped in the next time the app starts.</p></div>
        <div><b>{icon('bolt')}</b><h3>Fast on ordinary laptops</h3><p>The whole country fits on a normal drive, and the map answers at once because nothing waits on a server.</p></div>
        <div><b>{icon('check')}</b><h3>Tested before every release</h3><p>Each new version is run through an automated test of the real app on a Windows computer before it is published.</p></div>
      </div>
      <p class="keep">Keep a copy of the installer and a copy of your whole data folder, maps included, on a spare drive. With those two things you can set everything up again with no internet.</p>
    </div>
  </section>

  <section class="band white" id="included">
    <div class="wrap">
      <div class="sec-head"><h2>Everything that works with no internet</h2><p class="sec-sub">All of it is in the one free download. Nothing here is an extra, and nothing here needs a signal.</p></div>
      <div class="cards">''' + ''.join(f'<a class="card" href="./{href}"><b>{icon(ic)}</b><h3>{t}</h3><p>{p}</p></a>' for ic, t, p, href in EVERYTHING) + '''</div>
      <p class="keep"><a class="more" href="./">See every feature on the GoSeek Maps page</a></p>
    </div>
  </section>

  <section class="band tint">
    <div class="wrap narrow">
      <h2>What it does not do</h2>
      <p class="sec-sub">Knowing the limits is part of trusting a tool.</p>
      <ul class="plain-list">
        <li>No live traffic, closures or turn restrictions. Times assume open roads.</li>
        <li>Maps get older until you update them. New roads appear after you press Update maps.</li>
        <li>Wi-Fi location needs the internet. A USB GPS receiver does not.</li>
        <li>The app does not encrypt your saved data. Turn on the drive encryption that comes with Windows to protect a lost or stolen laptop.</li>
        <li>The GoSeek GPS receiver is still in development. Until it ships, the app works with a standard USB GPS receiver. <a href="gps#today">See the one we tested with</a></li>
      </ul>
    </div>
  </section>
''' + faq('Plain answers',
        ('Can anyone see my pins or where I have been?', 'No. Your places are stored only on your computer. There is no account and no server on our side that could hold them.'),
        ('Do I need the GPS receiver for the app to be secure?', 'No. The maps, search, directions and your saved places are private with or without it. The receiver adds one thing: your own position on the map with no internet.'),
        ('Can a GPS receiver be used to track me?', 'A GPS receiver only listens to satellites. It has no way to send your position anywhere. The app shows the position on the map and does not save it.'),
        ('What does the app send when it downloads or updates a map?', 'Only the request for the map area you picked, to a public map server. As with any download, that server can see your internet address. It gets nothing about you, your pins or your routes, and it cannot reach into the app. The new map is saved beside the old one and swapped in on your own computer.'),
        ('What happens to my position when location is on?', 'With a USB GPS receiver, nothing leaves the computer. With Wi-Fi, Windows itself sends the list of nearby networks to Microsoft to work out where you are. The app shows the position on the map and does not save it or send it anywhere.'),
        ('Will it still work if the internet is down for years?', 'Yes. Everything already on the computer keeps working: maps, search, directions, your routes, printing and a USB GPS receiver. The maps simply stay as they were on the day you downloaded them.'),
        ('Is my data encrypted?', 'The app keeps your data as ordinary files so you can back them up and they stay fast. To protect them if the laptop is lost or stolen, turn on the drive encryption that comes with Windows (BitLocker or Device encryption). It covers this app and everything else on the drive.'),
        ('Why does Windows warn me when I install it?', 'This is an early build and the installer is not yet signed with a publisher certificate, so Windows may show a warning for an unknown publisher. Signing is planned before the full release.')) + DOWNLOAD_BAND)

# ---------------------------------------------------------------- what's new
with open(os.path.join(HERE, 'site-changelog.html'), encoding='utf-8') as f:
    CHANGELOG = f.read()

PAGES['whats-new'] = dict(
    title="What's new | GoSeek Offline Maps",
    desc='New features in GoSeek Offline Maps, what is in the app today and what is in development.',
    body=page_head("What's new", 'An early build that gets better every week. Here is what just landed and what is next.') + f'''
  <section class="band white">
    <div class="wrap narrow log">
{CHANGELOG}
    </div>
  </section>

  <section class="band tint">
    <div class="wrap narrow">
      <h2>In development</h2>
      <ul class="plain-list">
        <li>The GoSeek GPS receiver. <a href="gps">See the design</a></li>
        <li>A signed installer, so Windows stops warning about an unknown publisher</li>
        <li>Mac and Linux versions</li>
      </ul>
    </div>
  </section>''' + DOWNLOAD_BAND)

# ---------------------------------------------------------------- download
PAGES['download'] = dict(
    title='Download | GoSeek Offline Maps',
    desc='Download GoSeek Offline Maps for Windows 10 and 11. Free during the early build.',
    body=page_head('Download GoSeek Offline Maps', 'One installer for Windows 10 and 11. No account to create.', f'''<div class="cta-row">
        <a class="btn big" href="#" data-download>{icon('download')}Download for Windows</a>
        <a class="btn big ghost" href="gps">See the GPS receiver</a>
      </div>
      <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>''') + '''
  <section class="band tint">
    <div class="wrap">
      <div class="sec-head"><h2>Up and running in four steps</h2></div>
      <ol class="steps four">
        <li><h3>Download the app</h3><p>Run the installer and choose where the app and your data are kept.</p></li>
        <li><h3>Walk through setup</h3><p>Read and accept the terms, pick dark or light, miles or kilometers.</p></li>
        <li><h3>Choose your maps</h3><p>A few states or the whole United States. You see an estimated size as you choose, and you can pause and resume.</p></li>
        <li><h3>Go offline</h3><p>Turn off Wi-Fi if you like. Everything keeps working.</p></li>
      </ol>
      <div class="pair">
        ''' + win('setup', 'The welcome page of setup.') + '''
        ''' + win('setup-maps', 'The Choose your maps page of setup with a list of states and an estimated download size.') + '''
      </div>
    </div>
  </section>
''' + faq('Questions',
        ('Which places does it cover?', 'Street-level maps, directions and address search cover the United States: all 50 states, DC, Puerto Rico and the U.S. Virgin Islands. Zoomed out, you can still see the whole globe with countries, cities and terrain.'),
        ('Does it need the internet at all?', 'Only to download the app and the maps you choose. After that you can stay offline for good. Updating maps later is up to you. Finding your location by Wi-Fi is also up to you, and uses the internet while it is on.'),
        ('How much space do the maps take?', 'The app with its starter map is about 375 MB installed. A few states are usually around 1 GB. The whole United States is roughly 15 to 20 GB. The app shows the size and your free disk space before it downloads anything.'),
        ('Windows says the publisher is unknown. Is that expected?', 'Yes, for now. This early build is not yet signed with a publisher certificate. On the Windows warning, choose More info, then Run anyway. If your PC has Smart App Control turned on, it blocks unsigned apps completely until the signed version is out.'),
        ('Where does the map data come from?', 'Street-level maps come from OpenStreetMap, the open map built by millions of contributors. The starter map and terrain come from Natural Earth. Both are open data.'),
        ('Is there live traffic, or business hours and reviews?', 'No. Those need a constant internet connection, which is the opposite of what this app is for.'),
        ('Will it run on a Mac, on Linux or on a phone?', 'Windows comes first. Mac and Linux versions are planned after the Windows version is finished.')))


def render(slug, page):
    def cur(href):
        return ' aria-current="page"' if href == slug or (href == './' and slug == 'index') else ''
    nav = ''.join(f'<a href="{href}"{cur(href)}>{label}</a>' for href, label in NAV)
    cart = f'<a class="cart" href="checkout"{cur("checkout")} aria-label="Cart and checkout">{icon("cart")}<span>Cart</span><b data-cart-count hidden>0</b></a>'
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{page["title"]}</title>
<meta name="description" content="{page["desc"]}">
<meta property="og:title" content="GoSeek Offline Maps">
<meta property="og:description" content="Secure offline maps of the United States that keep working when the internet does not.">
<meta property="og:image" content="img/directions.webp">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="site.css">
</head>
<body class="p-{slug}">

<header class="topbar">
  <div class="wrap topbar-in">
    <a class="brand" href="./"><img src="img/icon.png" alt="" width="34" height="34"><span class="word">GoSeek</span><span class="product">Offline Maps</span></a>
    <nav class="topnav" aria-label="Pages">{nav}</nav>
    <div class="top-actions">
      {cart}
      <a class="btn" href="download"{cur("download")}>{icon("download")}Download</a>
    </div>
  </div>
</header>

<main>{page["body"]}
</main>

<footer>
  <div class="wrap">
    <div class="foot-top">
      <div class="foot-brand">
        <a class="brand" href="./"><img src="img/icon.png" alt="" width="34" height="34"><span class="word">GoSeek</span><span class="product">Offline Maps</span></a>
        <p>Secure offline maps of the United States for Windows. Simple, fast and yours alone.</p>
        <div class="cta-row">
          <a class="btn onblue" href="download">{icon("download")}Download</a>
          <a class="btn line" href="checkout">{icon("cart")}Checkout</a>
        </div>
      </div>
      <nav aria-label="GoSeek Maps"><h4>GoSeek Maps</h4><a href="./#features">Features</a><a href="./#maps">Maps and search</a><a href="./#routes">Directions and routes</a><a href="./#export">Save and export</a><a href="./#location">Location and GPS</a><a href="whats-new">What's new</a></nav>
      <nav aria-label="Shop"><h4>GPS hardware</h4><a href="gps">GoSeek GPS receiver</a><a href="gps#how">How it works</a><a href="checkout">Cart and checkout</a></nav>
      <nav aria-label="Security and Reliability"><h4>Security and Reliability</h4><a href="security#system">The GoSeek system</a><a href="security#security">Security</a><a href="security#reliability">Reliability</a><a href="download">Download</a></nav>
    </div>
    <div class="foot-fine">
      <p>GoSeek Offline Maps is published by JTG Ventures.</p>
      <p>Map data © OpenStreetMap contributors (Open Database License). Detailed tiles by the Protomaps basemap project. Starter map and terrain made with Natural Earth. Place names from GeoNames (CC BY 4.0).</p>
    </div>
  </div>
</footer>

<script src="config.js"></script>
<script src="site.js"></script>
</body>
</html>
'''


for old in ('maps', 'routes', 'location'):
    p = os.path.join(SITE, old + '.html')
    if os.path.exists(p):
        os.remove(p)
        print('removed', old + '.html')
for slug, page in PAGES.items():
    with open(os.path.join(SITE, slug + '.html'), 'w', encoding='utf-8') as f:
        f.write(render(slug, page))
    print('wrote', slug + '.html')
