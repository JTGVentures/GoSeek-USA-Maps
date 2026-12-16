# Rules for working in this repository

This repository is public. Everything committed here can be read by anyone, forever.

## No personal details in the code

Never commit anything personal about the owner or anyone else. This applies to every file: source code, comments, tests, test data, screenshots, the guide, the website, release notes and commit messages.

That means none of the following:

- Names of people, home or work areas, street addresses, ZIP codes or coordinates tied to a real person
- Real pins, routes, notes or photos from anyone's own use of the app
- Screenshots or map views of a place where a real person lives or works
- Email addresses, phone numbers, account names, passwords, keys or recovery codes
- Notes about the owner's own computer, folders or equipment

## What to use for examples

- Wide map views: Colorado
- Street level views, addresses and routes: Albany, New York
- Names, pins and notes: made-up ones that describe no real person

## Before every commit

Read the change and ask whether a stranger could learn anything about a real person from it. If so, take it out. If a personal detail is found in a file that is already committed, tell the owner right away, because removing it from the history takes extra steps.

## The guide ships current with every release

The guide, named GoSeek Map Guide (`app/guide/guide.html` and the pictures in `app/guide/img`) is part of the product. Before every release:

- Read the guide against everything that changed since the last release. Every button name, menu item and step it mentions must match the app as it is now, and every new feature a person can see must be in it.
- Retake any picture that shows a screen that changed. A picture of an old screen counts as out of date even when the words are right.
- Pictures follow the rules above: Colorado for wide views, Albany, New York for street level, made-up pins and names.
- Build the guide and look at it once before publishing.
