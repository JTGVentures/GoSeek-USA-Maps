#!/usr/bin/env python3
"""Builds the website pages in site/ from the page list below, so every page shares one header and footer.
Run from the repo root:  python3 tools/build-site.py
The pages are plain HTML files. Vercel serves the site/ folder as it is."""
import os

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')

NAV = [('maps', 'Maps'), ('routes', 'Routes'), ('location', 'Location and GPS'), ('security', 'Security'), ('whats-new', "What's new")]


def shot(name, alt, cls='shot', lazy=True):
    return f'<figure class="{cls}"><img {"loading=\"lazy\" " if lazy else ""}src="img/{name}.webp" width="1600" height="1000" alt="{alt}"></figure>'


def feature(title, body, img, alt, flip=False, anchor=''):
    return f'''
  <section class="feature{" flip" if flip else ""}"{f' id="{anchor}"' if anchor else ''}>
    <div class="copy">
      <h2>{title}</h2>
      {body}
    </div>
    {shot(img, alt)}
  </section>'''


def ul(*items):
    return '<ul>' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'


def page_head(title, lead):
    return f'''
  <section class="page-head">
    <h1>{title}</h1>
    <p class="lead">{lead}</p>
  </section>'''


CLOSING = '''
  <section class="closing">
    <h2>Maps that work when nothing else does</h2>
    <a class="btn" href="download" data-download>Download for Windows</a>
    <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>
  </section>'''

PAGES = {}

# ---------------------------------------------------------------- home
PAGES['index'] = dict(
    title='GoSeek Offline Maps: secure offline maps of the United States',
    desc='Secure offline maps for Windows. Directions, search, your pins and routes, all on your own computer with no signal needed.',
    body=f'''
  <section class="hero">
    <p class="kicker">Secure offline maps</p>
    <h1>The whole country on your laptop.<br>No signal needed.</h1>
    <p class="lead">GoSeek Offline Maps is a map app for Windows that keeps working when the internet does not. Directions, search, your pins and your routes all live on your computer and nowhere else.</p>
    <div class="cta">
      <a class="btn" href="download" data-download>Download for Windows</a>
      <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>
    </div>
    {shot('hero', 'GoSeek Offline Maps showing the Colorado mountains in night colors, with saved pins for water, fuel and a cabin, and a planned route running west from Denver.', 'shot hero-shot', lazy=False)}
  </section>

  <section class="facts" aria-label="What makes it different">
    <div><h3>Works with zero bars</h3><p>Every road, town and label is read from files on your own drive. Storms, outages and dead zones do not matter.</p></div>
    <div><h3>Secure and private</h3><p>No account, no ads, no tracking. The map window is blocked from reaching the internet at all, and you can see the count of blocked requests.</p></div>
    <div><h3>Simple and fast</h3><p>Nothing waits on a server, so the map answers the moment you touch it. Every button says what it does when you hold the mouse over it.</p></div>
  </section>

  <section class="tiles" aria-label="What it does">
    <h2>Everything you plan with, in one place</h2>
    <div class="grid">
      <a class="tile" href="routes"><h3>Offline directions</h3><p>Turn-by-turn driving, biking and walking directions worked out on your computer, with the time and distance.</p></a>
      <a class="tile" href="routes#courses"><h3>Built-in routes, or draw your own</h3><p>Fastest, mainly highways, back roads or the less traveled way. Or shape the line yourself, on or off the road.</p></a>
      <a class="tile" href="routes#export"><h3>Save and export routes</h3><p>Keep routes on the map, print turn-by-turn directions as a PDF, or send a GPX file to a GPS unit.</p></a>
      <a class="tile" href="routes#measure"><h3>Measure distance</h3><p>Click points on the map for the length of each stretch, the total and the bearing.</p></a>
      <a class="tile" href="maps#search"><h3>Search and locate</h3><p>Find street addresses, towns, ZIP codes and coordinates with no internet, then save them as pins.</p></a>
      <a class="tile" href="location"><h3>Temporary, password-locked GPS</h3><p>Turn your position on only when you want it, by Wi-Fi or a USB GPS stick. It turns itself off again.</p></a>
    </div>
  </section>

  {feature('Private by design, and you can check', '<p>The app goes online for one thing only: downloading a map when you press the button. It sends nothing about you or your places.</p>' + ul('The map window cannot make internet requests', 'The app never accepts incoming connections', 'Your data sits in one folder you can back up or delete', 'Location stays off until you turn it on with your own password') + '<p><a class="more" href="security">How the app keeps your data safe</a></p>', 'privacy', 'The Privacy page in Settings explaining that the map never goes online and nothing can connect in.')}

  <section class="next">
    <h2>New in versions 0.3.4 to 0.3.8</h2>
    <div class="cols">
      <div>
        <ul>
          <li>Your position from a USB GPS receiver, with no internet</li>
          <li>Choose Wi-Fi or USB, and how long location stays on, each time you turn it on</li>
          <li>Capture: save any part of the map as a PDF or a picture</li>
          <li>Update maps: one button brings your maps up to date</li>
        </ul>
      </div>
      <div>
        <ul class="plain">
          <li>Recovery code saved as a ready-to-print PDF</li>
          <li>N, E, S and W on the edges of the map</li>
          <li>The date each map was downloaded</li>
          <li>ZIP code areas for the whole country, built in</li>
        </ul>
      </div>
    </div>
    <p class="after"><a class="more" href="whats-new">See everything that is new</a></p>
  </section>
{CLOSING}''')

# ---------------------------------------------------------------- maps
PAGES['maps'] = dict(
    title='Maps and search | GoSeek Offline Maps',
    desc='Street-level maps of the whole United States stored on your computer, with offline search for addresses, towns, ZIP codes and coordinates.',
    body=page_head('Maps and search', 'The whole United States, from the globe down to your street, stored on your own drive.') + feature(
        'From the globe down to your street',
        '<p>Zoom out and the map becomes a globe with natural terrain. Zoom in and it turns into clean roads, towns and highways, then streets, buildings and businesses once you add a street-level map for your states.</p>' + ul(
            'A starter map of the whole country is built in, with ZIP code areas',
            'Street-level maps cover all 50 states, DC, Puerto Rico and the U.S. Virgin Islands',
            'Download by state or for the whole country, with the size shown before you start',
            'One button updates your maps to the newest map data, and each map shows the day you downloaded it',
            'Map data from OpenStreetMap, refreshed daily at the source'),
        'terrain', 'The United States shown with natural terrain colors, state lines, interstates and major cities.') + feature(
        'Search and locate, with no internet',
        '<p>Type a place and results appear as you type. Search reads the same maps that are on your computer, so it works anywhere.</p>' + ul(
            'Street addresses with house numbers',
            'Towns, cities and ZIP codes',
            'ZIP code areas for the whole country built in, so any address or spot shows its ZIP code',
            'Coordinates in decimal, degrees or USNG / MGRS grid',
            'Your own pins and routes, by name or by a word in the note'),
        'search', 'Typing a house number and street in the search bar shows matching addresses with the town and ZIP code.', flip=True, anchor='search') + feature(
        'Street detail where you need it',
        '<p>Street-level maps show roads by name, parks, schools, hospitals, fuel, food and more. Click anything on the map to see what is there, save it as a pin or get directions to it.</p>',
        'street', 'A street-level map of a city neighborhood with named streets, parks and saved pins.') + feature(
        'Pins that hold what you need to remember',
        '<p>Mark water, fuel, camps, caches, rally points and hazards with 40 clear icons and 10 colors. Add notes and photos to any pin, and group pins into collections you can show or hide.</p>' + ul(
            'Click the map to drop a pin, right-click for more',
            'Notes and photos on every pin',
            'Import and export GPX for GPS units and phones'),
        'place', 'A saved place card with an icon picker, a collection, notes and three photos.', flip=True) + feature(
        'Dark for the night, light for the day',
        '<p>Both looks are built for quick reading, with a typeface designed for legibility. Small letters on the edges of the map show north, east, south and west, and move with the map when you turn it.</p><p>The app works with a mouse, a trackpad or a touchscreen, including pinch to zoom.</p>',
        'light', 'The same region in the light map style.') + CLOSING)

# ---------------------------------------------------------------- routes
PAGES['routes'] = dict(
    title='Offline directions and routes | GoSeek Offline Maps',
    desc='Turn-by-turn directions with no signal. Pick a built-in course or draw your own route, then save it, print it or export it.',
    body=page_head('Directions and routes', 'Plan the way there with no signal: follow the roads, pick your kind of route, or draw your own.') + feature(
        'Offline directions that follow the roads',
        '<p>Type or click your start and finish, and the route follows the roads, with the drive time, the distance, an arrival time and turn-by-turn steps. Add stops in between, or drag the line to send it another way.</p>' + ul(
            'Driving, biking and walking',
            'Other ways to go drawn on the map with their times',
            'Start from a typed address, a click on the map, one of your pins, or your own location') + '<p class="note">Directions are worked out on your computer from the map you downloaded. There are no live traffic, closures or turn restrictions, so check the route against the road in front of you.</p>',
        'route', 'Directions between two addresses in Albany, New York, with three ways to go drawn on the map, each with its time.') + '''
  <section class="steps" id="courses">
    <h2>Built-in routes, or create your own</h2>
    <ol class="plain five">
      <li><h3>Fastest</h3><p>The quickest way by road.</p></li>
      <li><h3>Mainly highways</h3><p>Stays on freeways and main roads as much as it can.</p></li>
      <li><h3>Back roads</h3><p>Keeps off freeways and uses smaller roads.</p></li>
      <li><h3>Less traveled</h3><p>Avoids freeways and busy main roads. Slower and quieter.</p></li>
      <li><h3>Draw my own</h3><p>Shape the line yourself, on or off the road, point by point.</p></li>
    </ol>
  </section>''' + feature(
        'Save and export your routes',
        '<p>Saved routes stay on the map and in your Saved list. Open any route and press Export to take it with you.</p>' + ul(
            '<b>Turn-by-turn PDF.</b> Every turn in order, with street names, distances and coordinates, ready to print',
            '<b>GPX file.</b> Load the route into a GPS unit or another map app, or bring it back later',
            '<b>Map picture.</b> The map with your route on it, as a PDF or a PNG'),
        'export', 'The Export menu on a route with three choices: turn-by-turn PDF, GPX file and map picture.', flip=True, anchor='export') + feature(
        'Capture any part of the map',
        '<p>Press Capture and the screen dims. Drag a box around the part you want, or use a portrait or landscape page frame and move the map under it. Save it as a PDF to print or as a picture.</p><p>The picture leaves out the panels and buttons and keeps your pins, your routes and the compass letters.</p>',
        'capture', 'The Capture bar at the top of a dimmed map, with a bright box marking the part to save.', anchor='capture') + feature(
        'Measure distance',
        '<p>Press Measure and click points on the map. You get the length of each stretch, the running total and the bearing, in miles or kilometers. One more click turns the path into a saved route.</p>',
        'measure', 'The measure tool showing two stretches with their distances and the total at the bottom of the map.', flip=True, anchor='measure') + CLOSING)

# ---------------------------------------------------------------- location
PAGES['location'] = dict(
    title='Location and GPS | GoSeek Offline Maps',
    desc='A temporary, password-locked location feature. Turn it on by Wi-Fi or a USB GPS stick, for as long as you choose. It turns itself off.',
    body=page_head('Location and GPS', 'Your position is off until you turn it on with your own password. You choose how, and for how long.') + feature(
        'Temporary by design',
        '<p>Most map apps follow you all the time. This one does the opposite. Find my location stays off until you set a password, and after that it runs only when you turn it on.</p>' + ul(
            'Starts at 15 minutes every time. Pick 1 hour, 4 hours, your own time, or until you turn it off',
            'Turns off by itself at that time, when you close the app, and when the computer is locked or goes to sleep',
            'One button on the map turns it off right away',
            'Turning it on again always asks for your password'),
        'location-choose', 'The Turn on location box with a choice of USB GPS receiver or Wi-Fi, how long to keep it on, and the password.') + feature(
        'Wi-Fi or a USB GPS stick',
        '<p>Each time you turn location on, you choose how the app finds you.</p>' + ul(
            '<b>USB GPS receiver.</b> Works with no internet and sends nothing anywhere. The dot follows you as you move, with your speed and the number of satellites',
            '<b>Wi-Fi.</b> Windows works out where the computer is from nearby networks. It needs the internet, and Windows sends the list of networks to Microsoft') + '<p class="note">USB support is new in version 0.3.4. It is built for receivers that send standard GPS text (called NMEA) through a COM port, which is how most USB GPS sticks work.</p>',
        'location', 'A street map with a blue dot for your position and a box that says location is on, using a USB GPS receiver with nine satellites.', flip=True) + '''
  <section class="steps">
    <h2>Locked behind your own password</h2>
    <ol class="plain">
      <li><h3>A password only you know</h3><p>It does one thing: it turns on Find my location. Only a scrambled form of it is kept on your computer.</p></li>
      <li><h3>A recovery code on paper</h3><p>Setup gives you a one-time code as a page to print. It is the only way back in if you forget the password.</p></li>
      <li><h3>Wrong tries slow down</h3><p>After a few wrong passwords the app makes you wait before trying again.</p></li>
      <li><h3>Nothing is logged</h3><p>Your position is shown on the map and is not written to a file or sent anywhere by the app.</p></li>
    </ol>
  </section>

  <section class="receiver" id="receiver">
    <div class="copy">
      <p class="kicker">Coming soon</p>
      <h2>The GoSeek GPS receiver</h2>
      <p>A USB GPS stick chosen and set up to work with GoSeek Offline Maps out of the box: plug it in, turn location on, and the dot appears with no internet at all.</p>
      <p>Until it is ready, the app works with a standard USB GPS receiver you already own.</p>
      <div class="cta left">
        <a class="btn" href="#" data-receiver aria-disabled="true">Coming soon</a>
        <p class="fine" data-receiver-note>The buy button turns on here when the receiver is available.</p>
      </div>
    </div>
    <div class="stick" aria-hidden="true">
      <svg viewBox="0 0 360 220" width="360" height="220" role="img"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c2738"/><stop offset="1" stop-color="#121a27"/></linearGradient></defs>
        <rect x="24" y="82" width="64" height="56" rx="6" fill="#8d96a3"/><rect x="36" y="96" width="14" height="10" fill="#080c13"/><rect x="36" y="114" width="14" height="10" fill="#080c13"/>
        <rect x="84" y="62" width="250" height="96" rx="22" fill="url(#g)" stroke="rgba(255,255,255,.16)"/>
        <circle cx="296" cy="110" r="6" fill="#4fce8a"/>
        <g transform="translate(118 84) scale(.1)"><path d="M256 46 L432 102 V250 C432 368 350 440 256 472 C162 440 80 368 80 250 V102 Z" fill="#3f6ff0"/><path d="M 173.3 230.4 A 84 84 0 1 0 241.4 162.3" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/><circle cx="196.6" cy="185.6" r="24" fill="#fff"/></g>
        <text x="178" y="119" fill="#f0f3f7" font-family="Archivo, Arial, sans-serif" font-size="26" font-weight="600">GoSeek</text>
      </svg>
    </div>
  </section>''' + CLOSING)

# ---------------------------------------------------------------- security
PAGES['security'] = dict(
    title='Security and privacy | GoSeek Offline Maps',
    desc='How GoSeek Offline Maps keeps your places, routes and location on your own computer: no account, no tracking, and a map window that cannot reach the internet.',
    body=page_head('Secure offline maps', 'Your places, routes and location stay on your computer. Here is exactly how.') + feature(
        'The map cannot go online',
        '<p>The app goes online for one thing only: downloading a map when you press the button. Everything else is shut.</p>' + ul(
            'The map window is blocked from making any internet request',
            'The app never listens for incoming connections',
            'No account, no ads, no usage tracking, no crash reports sent anywhere',
            'A counter in Settings shows how many requests were blocked'),
        'privacy', 'The Privacy page in Settings explaining that the map never goes online and nothing can connect in.') + '''
  <section class="steps">
    <h2>Built to stay closed</h2>
    <ol class="plain">
      <li><h3>Your data is yours</h3><p>Pins, routes, notes and photos sit in one folder that you pick. Back it up, move it or delete it whenever you like.</p></li>
      <li><h3>Location is locked</h3><p>Find my location needs your password every time, turns itself off, and is never written to a file.</p></li>
      <li><h3>The window is sealed</h3><p>The part of the app that draws the map runs in a sandbox with no access to your files, camera, microphone or other programs.</p></li>
      <li><h3>Nothing to hijack</h3><p>The app refuses to open outside pages or pop-ups, and the installed program cannot be started in a debugging mode.</p></li>
    </ol>
  </section>

  <section class="faq">
    <h2>Plain answers</h2>
    <details><summary>Can anyone see my pins or where I have been?</summary><p>No. Your places are stored only on your computer. There is no account and no server on our side that could hold them.</p></details>
    <details><summary>What does the app send when it downloads or updates a map?</summary><p>Only the request for the map area you picked, to a public map server. As with any download, that server can see your internet address. It gets nothing about you, your pins or your routes, and it cannot reach into the app. The new map is saved beside the old one and swapped in on your own computer.</p></details>
    <details><summary>What happens to my position when location is on?</summary><p>With a USB GPS receiver, nothing leaves the computer. With Wi-Fi, Windows itself sends the list of nearby networks to Microsoft to work out where you are. The app shows the position on the map and does not save it or send it anywhere.</p></details>
    <details><summary>Is my data encrypted?</summary><p>The app keeps your data as ordinary files so you can back them up and they stay fast. To protect them if the laptop is lost or stolen, turn on the drive encryption that comes with Windows (BitLocker or Device encryption). It covers this app and everything else on the drive.</p></details>
    <details><summary>Why does Windows warn me when I install it?</summary><p>This is an early build and the installer is not yet signed with a publisher certificate, so Windows may show a warning for an unknown publisher. Signing is planned before the full release.</p></details>
  </section>''' + CLOSING)

# ---------------------------------------------------------------- what's new
PAGES['whats-new'] = dict(
    title="What's new | GoSeek Offline Maps",
    desc='New features in GoSeek Offline Maps, what is in the app today and what is in development.',
    body=page_head("What's new", 'An early build that gets better every week. Here is what just landed and what is next.') + '''
  <section class="log">
    <article>
      <h2>Version 0.3.8</h2>
      <ul>
        <li><b>Simpler route dots.</b> Each stretch of a route has one blue dot, on the line, in the middle. Drag it to send that stretch another way. Dragging no longer adds more dots.</li>
        <li><b>Markers where they belong.</b> Stops and dots are drawn exactly on their spot. In earlier builds they could appear shifted away from the route.</li>
        <li><b>Cleaner printed maps.</b> A captured map now fills the page, with no text printed over it. The page carries the title, the date and one credit line. Route maps also show the distance and time.</li>
        <li><b>Light colors for paper.</b> If you use the dark look, Capture takes the picture in the light map colors so it prints clearly and saves ink. One press keeps the dark colors.</li>
        <li><b>A clear Online light.</b> The light at the bottom left turns red and says Online while Wi-Fi location is on. With a USB GPS receiver it says GPS on, since that uses no internet.</li>
      </ul>
    </article>
    <article>
      <h2>Version 0.3.7</h2>
      <ul>
        <li><b>Right-click routes, in any order.</b> "Add a stop here" on the right-click menu now works before the route has a start and a finish. Build a route as start, stops, finish, or in any other order, and each stop keeps its place.</li>
        <li><b>Easier clicks.</b> A click on the map still counts when the pointer slips a little, which helps on trackpads and touchscreens. The bending dots step aside while you place a stop.</li>
      </ul>
    </article>
    <article>
      <h2>Version 0.3.6</h2>
      <ul>
        <li><b>ZIP codes built in.</b> ZIP code areas for the whole United States now come with the app. Click any spot or look up any address and its ZIP code is there, with no download and no internet.</li>
      </ul>
    </article>
    <article>
      <h2>Version 0.3.5</h2>
      <ul>
        <li><b>Update maps.</b> One button checks for newer map data and downloads it again for the maps you have. Your current maps keep working until it is done, and the app switches when it restarts.</li>
      </ul>
    </article>
    <article>
      <h2>Version 0.3.4</h2>
      <ul>
        <li><b>USB GPS receiver.</b> Find your position with no internet. The dot follows you as you move, with speed and satellite count.</li>
        <li><b>Choose how and how long.</b> Each time you turn location on, pick Wi-Fi or USB and how long it stays on: 15 minutes, 1 hour, 4 hours, your own time, or until you turn it off.</li>
        <li><b>Clear on and off.</b> A box above the location button shows what is on and has a Turn off location button. The button itself shows a line through it while location is off.</li>
        <li><b>Safer by default.</b> Location also turns off when the computer is locked or goes to sleep.</li>
        <li><b>Recovery code as a PDF.</b> Save a ready-to-print page with your recovery code on it.</li>
        <li><b>Capture.</b> Save any part of the map as a PDF or a PNG picture: drag a box, or use a portrait or landscape page frame.</li>
        <li><b>Export, three ways.</b> Turn-by-turn PDF, GPX file, or a picture of the map with the route on it.</li>
        <li><b>Compass letters.</b> N, E, S and W on the edges of the map, and on captured pictures. They move when you turn the map.</li>
        <li><b>Map dates.</b> Each downloaded map shows the day you downloaded it.</li>
      </ul>
    </article>
    <article>
      <h2>Version 0.3.3</h2>
      <ul>
        <li>Maps you pick in setup start downloading when setup finishes, with progress under the Settings button.</li>
        <li>Turn-by-turn directions as a PDF.</li>
        <li>Bigger, easier handles for drawing your own route.</li>
      </ul>
    </article>
    <article>
      <h2>Versions 0.3.0 to 0.3.2</h2>
      <ul>
        <li>Directions that follow the roads with no internet, with course choices and other ways to go.</li>
        <li>Street address search, a built-in how-to guide and a Windows installer.</li>
        <li>Whole-country downloads that pause, resume and recover from interruptions.</li>
      </ul>
    </article>
  </section>

  <section class="next">
    <h2>In development</h2>
    <div class="cols">
      <div><ul class="soon">
        <li>The GoSeek GPS receiver</li>
        <li>A signed installer</li>
      </ul></div>
      <div><ul class="soon">
        <li>Mac and Linux versions</li>
      </ul></div>
    </div>
  </section>''' + CLOSING)

# ---------------------------------------------------------------- download
PAGES['download'] = dict(
    title='Download | GoSeek Offline Maps',
    desc='Download GoSeek Offline Maps for Windows 10 and 11. Free during the early build.',
    body='''
  <section class="page-head">
    <h1>Download GoSeek Offline Maps</h1>
    <p class="lead">One installer for Windows 10 and 11. No account to create.</p>
    <div class="cta">
      <a class="btn" href="#" data-download>Download for Windows</a>
      <p class="fine" data-download-note>Windows 10 and 11. About 150 MB, plus the maps you choose.</p>
    </div>
  </section>

  <section class="steps">
    <h2>Up and running in four steps</h2>
    <ol>
      <li><h3>Download the app</h3><p>Run the installer and choose where the app and your data are kept.</p></li>
      <li><h3>Walk through setup</h3><p>Read and accept the terms, pick dark or light, miles or kilometers.</p></li>
      <li><h3>Choose your maps</h3><p>A few states or the whole United States. You see an estimated size as you choose, and you can pause and resume.</p></li>
      <li><h3>Go offline</h3><p>Turn off Wi-Fi if you like. Everything keeps working.</p></li>
    </ol>
    <div class="pair">
      ''' + shot('setup', 'The welcome page of setup.') + '''
      ''' + shot('setup-maps', 'The Choose your maps page of setup with a list of states and an estimated download size.') + '''
    </div>
  </section>

  <section class="faq">
    <h2>Questions</h2>
    <details><summary>Which places does it cover?</summary><p>Street-level maps, directions and address search cover the United States: all 50 states, DC, Puerto Rico and the U.S. Virgin Islands. Zoomed out, you can still see the whole globe with countries, cities and terrain.</p></details>
    <details><summary>Does it need the internet at all?</summary><p>Only to download the app and the maps you choose. After that you can stay offline for good. Updating maps later is up to you.</p></details>
    <details><summary>How much space do the maps take?</summary><p>The app with its starter map is about 375 MB installed. A few states are usually around 1 GB. The whole United States is roughly 15 to 20 GB. The app shows the size and your free disk space before it downloads anything.</p></details>
    <details><summary>Windows says the publisher is unknown. Is that expected?</summary><p>Yes, for now. This early build is not yet signed with a publisher certificate. On the Windows warning, choose More info, then Run anyway. If your PC has Smart App Control turned on, it blocks unsigned apps completely until the signed version is out.</p></details>
    <details><summary>Where does the map data come from?</summary><p>Street-level maps come from OpenStreetMap, the open map built by millions of contributors. The starter map and terrain come from Natural Earth. Both are open data.</p></details>
    <details><summary>Is there live traffic, or business hours and reviews?</summary><p>No. Those need a constant internet connection, which is the opposite of what this app is for.</p></details>
    <details><summary>Will it run on a Mac, on Linux or on a phone?</summary><p>Windows comes first. Mac and Linux versions are planned after the Windows version is finished.</p></details>
  </section>''')


def render(slug, page):
    nav = ''.join(f'<a href="{s}"{" aria-current=\"page\"" if s == slug else ""}>{label}</a>' for s, label in NAV)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{page["title"]}</title>
<meta name="description" content="{page["desc"]}">
<meta property="og:title" content="GoSeek Offline Maps">
<meta property="og:description" content="Secure offline maps of the United States that keep working when the internet does not.">
<meta property="og:image" content="img/hero.webp">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="site.css">
</head>
<body>

<header class="nav">
  <a class="brand" href="./"><img src="img/icon.png" alt="" width="34" height="34"><span class="word">GoSeek</span><span class="product">Offline Maps</span></a>
  <nav aria-label="Pages">{nav}</nav>
  <a class="btn small" href="download"{" aria-current=\"page\"" if slug == "download" else ""}>Download</a>
</header>

<main>{page["body"]}
</main>

<footer>
  <nav aria-label="Pages"><a href="./">Home</a>{"".join(f'<a href="{s}">{label}</a>' for s, label in NAV)}<a href="download">Download</a></nav>
  <p>GoSeek Offline Maps is published by JTG Ventures.</p>
  <p>Map data © OpenStreetMap contributors (Open Database License). Detailed tiles by the Protomaps basemap project. Starter map and terrain made with Natural Earth. Place names from GeoNames (CC BY 4.0).</p>
</footer>

<script src="config.js"></script>
<script src="site.js"></script>
</body>
</html>
'''


for slug, page in PAGES.items():
    with open(os.path.join(SITE, slug + '.html'), 'w', encoding='utf-8') as f:
        f.write(render(slug, page))
    print('wrote', slug + '.html')
