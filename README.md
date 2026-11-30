# OpenSafe

Free home inventory and asset manager for Windows. Record what you own: photos, receipts, serial numbers, warranties, insurance and service history. Add items from your phone or tablet with OpenSafe Capture.

Everything stays on your PC. There's no account, no cloud and no subscription.

![Home page](docs/dashboard.png)

## Finding your way

The sidebar has five sections. The pages of the section you're in are listed under it in the sidebar, one click each. (If you'd rather have them as tabs along the top of the page, untick **List the pages of the section you're in under it in the sidebar** in **Settings → Look & layout → Sections and pages**.) A section opens on the page you were last on in it:

- **Home:** **Overview** and **Reminders**.
- **Things:** **Places** (first), **All items** and **Packing lists**.
- **Paperwork:** **Folders** (first), **Documents**, **Cases**, **Data**, **Contacts**, **Insurance** and the **Vault**.
- **Money:** Bills & budget: **This month**, **Transactions**, **Bills & income**, **Coming up**, **Savings goals**, **Ways to save**, **Plan** and **Net worth**.
- **Tools:** **Reports & printing**, **Phone app**, **Import & backup** and **Help & what's new**.
- **Settings**, **Lock OpenSafe** (when password protection is on) and **+ New** sit at the bottom. Settings has four tabs: **Security & reminders**, **Your lists**, **Look & layout** and **Secretary**.

**Getting about:**

- **Back and forward:** the arrows by the OpenSafe name at the top of the sidebar, **Alt+←** and **Alt+→**, or the back and forward side buttons on a mouse. They go back through the pages, items, documents and cases you've opened.
- **Ctrl+1 to Ctrl+5** open Home, Things, Paperwork, Money and Tools.
- **Home** has a row of quick buttons (**Add item**, **Add document**, **New case**, **Log a call**, **Import statement**, **Ask the secretary**) and **Recently opened**: the last items, documents and cases you opened, one click each. They're also in **Ctrl+K**.
- **+ New** at the bottom of the sidebar has **Case…** and **Phone call…** as well as Item, Document, Letter, Complaint and the rest.

Hold a section in the sidebar for a moment and drag it to change the order (or Alt+↑ / Alt+↓). **Settings → Look & layout → Sections and pages** hides a page or a whole section you don't use; right-clicking a section hides it too.

**Folders, like Outlook.** **Things → Places** and **Paperwork → Folders** have a list on the left that opens and closes (click the arrow, or use → and ←), and on the right the folders inside the one you're in, as tiles to click into, then what's kept right there. A trail along the top (All places › Home › Garage) and the back arrow take you up again.

- **Places:** every room, cupboard, shelf and box, with how many things are in it and what they're worth. **New place here…** makes one inside the place you're in; **Rename…** renames it, and its items, the places inside it, and its photos and videos go with it. Tick **Include what's inside the places above** to see everything at once. **No location set** lists items with no place.
- **Folders:** **Documents** and **Data** as folders (including the folders made by **Add a folder from the PC**), and **Cases** with each case's letters oldest first. **New folder…** makes one even before anything is in it; **Rename…** and **Remove** (for an empty one).
- **More → Find duplicates…** on Folders finds documents and files kept more than once: the same file (compared by its contents, so a different name doesn't hide it) or the same letter twice (same title, date and sender, for example scanned and emailed). Keep the ticked one: files it doesn't have are copied in, missing details (sender, date, folder, case) are filled in, links to items and tags are kept, and the others go to Deleted for 30 days. It also finds folders and cases with the same name written differently ("Tax" and "tax"). **Find duplicates…** on Places finds places like "Living room" and "living-room", or "Garage" and "Home / Garage", and moves everything into the one you tick. **Not the same** stops a group being shown again. Items have their own: **All items → More → Find duplicates…**.
- **More → Sort into folders…** on Folders reads the words in your documents and files (the same words search uses, read on this PC, nothing sent anywhere) and suggests a folder for each one that isn't in a folder yet:
  1. **A sender you've filed before** goes where you last put that sender's things. It learns whenever you move or edit something into a folder, and renaming a folder updates what it learned.
  2. **Your own folders:** a folder whose name appears in it (a folder called "Harley" gets things that mention Harley; the deepest matching folder wins).
  3. **Everyday topics:** Military & Veterans UK, Child maintenance, Benefits, Tax, Bank & money, Pensions, Health, Home, Vehicles, Insurance, Legal & complaints, Work, Receipts & orders, Travel, Identity, Pets and Boat. If you already have a folder for a topic (say "Money / Bank"), that's used instead of making a new one.

  Each suggestion says why ("Mentions HMRC, tax code"). The ones it's sure about are ticked; **Not sure** ones aren't. Change any folder before moving, and **Move the ticked ones**. It matches words rather than understanding them, so check the suggestions. Short abbreviations (CMS, MOT, PIP, MP, GP…) only count in capitals.
  - **Sort new documents and files automatically:** once a new one has been read, it's filed if the sorter is sure, and only once. Its page then says **Put in … automatically**, with the reason and **Undo**. Undo takes it out of the folder, and it isn't sorted again. Things already in a folder are never moved.
  - **A folder for each year inside** puts them in Tax / 2026 and so on, by the date on them.
- **Dates:** lists, case timelines, **Sort by date** and bundles go by the date on a letter or file. That's the one you entered, or else the date OpenSafe read from its words, shown with **(read from it)**: a line starting "Date", or the first date near the top that isn't a deadline. Only if there's no date on it is the day it was added used, shown as **Added …**. To correct a date, edit it and enter the date yourself.
- Drag items onto a place, or documents onto a folder or a case, in the list or on the tiles. Hold over a closed folder in the list and it opens.

**Home** is an overview: a tile for each area (Things, Paperwork, Money, Insurance) with its key number, which opens that area when clicked; **Needs you** (overdue reminders, a possible shortfall, categories over their limit, payments with no category, regular payments found, automatic backups off, items with no receipt, photo, serial number or insurer), each line going straight to the place to deal with it; **Coming up**; and below, **Your things** (value by category, recently added, product recalls, places and who owns what).

**Getting started** on Home lists ten first steps (a few items, a photo or receipt, insurance, a document, automatic backups, a password, a bank statement, a case, the secretary, and something sent from the phone app), showing the next three. Each ticks itself once it's done; **Hide** puts the guide away, and it goes by itself when all seven are done.

**?** by each page's heading says what the page is for in plain English. Some words explain themselves when you point at them (dotted underline), such as APR, Net worth and Carry over.

**Ctrl+K** opens a box where you type to go anywhere or do anything: pages, items (by name, brand, model or serial number), documents, bills and actions such as "Import a bank statement" or "Add a savings goal". **↑ ↓** choose and **Enter** goes. Press **?** for the list of keyboard shortcuts: **Ctrl+N** add an item, **Ctrl+F** search items, **Ctrl+I** import a bank statement, **Ctrl+S** save the open form, **Ctrl+Z** undo, **Ctrl + / − / 0** text size, **Esc** close, and **Alt+↑ / Alt+↓** to move the sidebar section you're on.

**Colour and movement** (Settings → Look & layout): **Colourful** (the default) gives each section and page its own colour: the section icons in the sidebar and the pages listed under them, a soft wash of the page's colour across the top of each page, coloured badges on card headings, list rows and Home's quick buttons. **Calm** is the plainer look. With **Animations** on (or **Match Windows**, when Windows' own "Animation effects" is on), pages, cards and lists move in gently, the section you open gives a little hop, Home's and Money's larger figures count up as the page opens, a count that goes up (Reminders, Inbox) bumps, today rings softly in the Calendar, and a ✓ message gives a small burst of colour. Turn Animations off for a still screen.

**Simple mode** (Settings → Look & layout) hides the advanced options until you want them: the Plan and Net worth tabs in Bills & budget, splitting a payment, carry-over, Two PCs and Watch a folder. Nothing is deleted.

When something goes wrong, the message says what happened in plain words (for example "That file is open in another app") and has **Copy details**, which copies the version, page, time and the original system message, ready to paste when asking for help.

Keyboard and screen readers: every button can be reached with Tab and has a name a screen reader can read; tabs are announced as tabs, the sidebar marks the page you're on, Tab stays inside an open form, and focus goes back where it was when the form closes. Windows' high-contrast themes are followed.

**Help & what's new** (under Tools) lists what changed in recent versions, and has a short checklist for trying the newest features on your own PC and phone, with ticks, notes and **Copy results**. After an update, Home shows a one-line note with a link to it.

**+ New** at the bottom of the menu adds an item, a document, Data files, a packing list or an insurance policy from any page.

The search box at the top of the menu (**Search everything…**) searches items, Documents and Data from any page, including the words inside letters, emails and the receipts and manuals attached to items. Results are grouped, with the matching words highlighted; **Show in Items**, **Show in Documents** or **Show in Data** carries the search across. Filters on Items, Documents and Data are drop-down chips (**Category ▾**, **Place ▾**, **Status ▾**, **Sort ▾**); **×** on a chip clears it. Less-used page actions (duplicates, deleted items, import and export, printing) are under **More ▾**.

**Right-click** an item, a document or Data entry, a file or a place for the things you can do with it (open, edit, move, link, duplicate, print a label, delete).

**Moving things:**
- **Items to a place:** tick several items and use **Move to ▾**, right-click → **Move to a place…**, or drag items (one, or all the ticked ones): a panel of your places appears, and you drop them on one. Item rows on the Places page can be dragged too. **New place…** makes a new one.
- **Between Documents and Data, and into Data folders:** tick entries and use **Move to ▾**, right-click, or drag them onto the panel that appears. A document moved to Data and back keeps its type.
- **Linking documents to items:** right-click a document → **Link to an item…**, or on an item's page use **+** in **Linked documents and files**. A linked letter, manual or email stays where it is and also shows on the item's page. **×** unlinks it (nothing is deleted).

On an item's page, **Edit** and **Log service** are always shown; less-used actions (duplicate, QR label, claim pack, sell, vault, delete) are under **More**.

## Features

- **Items:** name, category, location, brand, model, serial number, condition, status (owned, lent out, in repair, sold, disposed, lost/stolen), purchase date and price, supplier, current value, warranty end date, insurer, policy number, insured value, tags and notes.
- **Photos and documents:** drag in photos, receipts, manuals and warranty cards (PDF, images, Office files). Choose a cover photo and click any photo to enlarge it.
- **Documents and Data:** keep letters, papers, emails and files that aren't tied to one item, and search the words inside them (see below).
- **Vehicles and boats:** registration, VIN/frame number, engine number, mileage, MOT, road tax and service dates for cars, vans and motorbikes. Hull ID, registration, MMSI, call sign, engine hours and mooring for boats. MOT, tax and service dates come with reminders.
- **Lending and selling:** who has an item and when it's due back (with a reminder), or the sale date, price and buyer.
- **Insurance policies:** record each policy once (insurer, number, renewal date, premium, excess, cover limit, claims line), link the items it covers, and get a reminder before renewal.
- **Automatic backups:** a full backup, photos included, made daily, weekly or monthly to a folder such as OneDrive or a USB stick, keeping the newest few.
- **Dark mode:** light, dark, or match Windows.
- **Service log:** MOTs, services, repairs, batteries and inspections, with cost, mileage and a "next due" date.
- **Reminders:** warranty end dates and next-due service dates, looking ahead a number of days you choose, plus a Windows notification at start-up for anything due within 7 days.
- **Home page:** total value, amount paid, insured value, value by category, what's coming up, and gaps to fill (no serial number, no receipt, no insurer, no photo).
- **Change many items at once:** tick items in the list and choose **Change…** to set their location, category, status (with who has them or who bought them) or insurance policy in one go.
- **Search:** finds items by name, brand, model, serial number, barcode, registration, VIN, hull ID, who has it (name or phone/email), insurer, policy number and notes, and by the words inside the receipts, invoices and manuals attached to them (the row shows *In file: …* with the words found).
- **Rooms within locations:** write a location as a path, such as *Home / Garage / Shelf 2*. Choosing *Home / Garage* in Items includes everything on its shelves, and **Places** shows a count and value for each place. The phone's stock check works the same way.
- **Item sets:** on an item's page, **Add parts…** groups the things that go with it (a drill's batteries and charger, a boat's tender and outboard). Each part keeps its own details; the set shows its total value, and a claim pack for the main item includes its parts.
- **Value over time:** each change to an item's value is recorded with the date, and you can add valuations (for example from a jeweller). In **Settings → Value drop per year** you can set a percentage per category; items with no value entered then get an estimate from the price paid and how long you've had them. Estimates are used on the Home page and item pages, not in claim packs or reports.
- **Import from a spreadsheet:** **Import & backup → From a spreadsheet** reads a CSV file (save it from Excel as *CSV UTF-8*), suggests which column is which, reads UK dates and £ prices, and skips rows already in OpenSafe. OpenSafe's own CSV export imports back the same way.
- **Deleted items:** deleting an item moves it, with its photos and documents, to **Items → Deleted items** for 30 days, where you can restore it. After 30 days it's deleted for good. Items deleted from the vault stay encrypted in the vault's own bin.
- **Grab list:** tick **On the grab list** for the things to save first in a fire or flood (or use **Change…** on several). **Reports → Grab list** prints one page sorted by room, and the phone's **Items** section has a **Grab list** filter that works offline.
- **Web page link:** save the product page, manual or shop for an item and open it with one click. It also shows on the phone.
- **Report by room:** the PDF report can be grouped by room / location, and limited to one place (for example only *Home / Garage*).
- **Labels for boxes, shelves and rooms:** **Reports → Labels for boxes, shelves and rooms** prints QR labels for places. Scanning one in Capture shows what's there, and **Put items here** lets you scan items one after another to move them in (handy when packing or moving house), or start a stock check of that place.
- **Videos and room walk-throughs:** add videos (MP4, MOV and others, up to 1 GB) to an item's documents, or photos and videos of a whole room: choose the place in **Places** and use **Add photos or videos…**. They're stored like your other files, encrypted when password protection is on.
- **Bought abroad:** choose the currency and enter what you paid, and **Work out £** fills in the price in pounds using the reference rate on the date bought ([Frankfurter](https://frankfurter.dev), European Central Bank data; a weekend date uses the working day before). Your card may have charged a different rate, so the £ amount from your statement is more exact if you have it.
- **Borrowed things:** status **Borrowed** records what belongs to someone else, who it's from and a "give back by" reminder. Borrowed items aren't counted in your values or insurance totals; **Given back** clears them away.
- **Who owns it:** an **Owner** for each item (for example a partner or a child). Filter Items by owner, see **Who owns what** on the Home page, and print a report for one person.
- **Spending by year:** **Reports** shows what you paid each year, and on what.
- **Possible duplicates:** **Items → Duplicates…** finds items entered twice (same serial number, barcode, or name with the same price or date). Merge them into one (photos, documents, service log and value history move across; the others go to Deleted items), or mark them as not duplicates.
- **Delete several at once:** tick items and choose **Delete…**; they go to Deleted items.
- **Product recall check:** **Home → Check for recalls** searches the UK government's product safety alerts, reports and recalls (GOV.UK) for the brand and model of each item that has a model number. A result only counts when its title or description contains the model number (and the brand), and you can mark matches as "Not mine". Always check the exact model and batch on the GOV.UK page.
- **Reminders when OpenSafe is closed:** **Settings → Keep reminders running** starts OpenSafe quietly with Windows, by the clock. Once a day (8am–9pm) it shows a notification if anything is due in the next 7 days. Closing the window still locks OpenSafe. With password protection on, the notification only says how many things are due, and only the due dates (no item names) are kept in its unencrypted settings file.
- **Read a serial number from a photo:** **Read label** on a photo of a rating plate, sticker or box reads the serial and model number on this PC (nothing is uploaded) and lets you copy them into the item.
- **Upkeep** (a tab on every item): **jobs that come round again**, every so many days, weeks, months or years and/or every so many miles (engine hours for a boat): a service, tyre pressures, chain lube, antifouling, flea treatment, worming, a boiler service. Each shows in Reminders when due (a mileage one when you're within 500 miles, going by the item's mileage). **Done…** puts it in the service log (with the mileage and cost) and sets the next date and mileage from then. Quick-add buttons offer the usual ones for a vehicle, boat, pet or meter. **Spares and parts**: what you keep for it, the part number, how many and where.
- **Fuel** (vehicles and boats): each fill-up's litres, cost and mileage. Miles per gallon (UK gallons) is worked out between two fill-ups ticked **Filled to the top**, with top-ups in between counted; plus cost per mile and the last year's spend. A fill-up's mileage updates the vehicle's mileage.
- **Pets and meters:** **Edit → Extra details for → A pet** (animal, breed, born, microchip, vet and their phone, food) gives a **Vet and care log**; **A meter** (gas, electricity or water, supplier, meter number, unit, account) gives a **Readings** tab with use per day between readings, and flags a reading lower than the one before.
- **It's faulty: letter to the seller…** (an item's **More** menu): a letter to the shop under the Consumer Rights Act 2015, worded by how long ago you bought it: within 30 days, the short-term right to reject for a full refund (sections 20 and 22); up to six months, a repair or replacement, with the fault taken to have been there from the start unless they show otherwise (sections 19(14) and 23); after that, a repair or replacement because the goods should be durable (sections 9 and 23). It goes to the "Bought from" shop, with the date, price and serial number. Fill in what's wrong and check it before sending; it isn't legal advice. Your claim is against the seller, not the maker.
- **Covered twice?** On Insurance, two policies of the same kind that are both running (two travel policies, say, one from your bank account) are shown together, to check you're not paying twice for the same cover.
- **Insurance premium history:** **Renewed…** on a policy keeps last year's insurer, premium and excess, and shows the change each year. Earlier years can be added from old paperwork.
- **Date bought from photos:** for items with no date bought, OpenSafe suggests the date the first photo was taken (from the photo's own data). Capture reads it before shrinking a photo, so phone photos work too.
- **Packing lists:** **Packing lists** on the PC: make a list for a trip from your items plus other things to take (sun cream, passport), and tick them off as packed and back home. On the phone (load a new inventory file), **Items → Packing lists** shows the list in Packing and Coming home modes; tap to tick, or scan item labels. Ticks made on the phone go back to the PC with your next **Send to PC** (OpenSafe 2.31 or later).
- **Projects on the phone:** with a new inventory file, **Items → Projects** lists your projects with their steps and money. Open one to tick steps, **Add a step** (with an optional date) and **Add spending**, and see the mind map as a list and the choices made. These go back to the PC with your next **Send to PC** (OpenSafe 2.47 or later): ticks are applied (a step with a cost adds it to Spent, as on the PC), and steps and spending are added once, even if the same file is imported twice.
- **Calendar on the phone:** **Calendar** in Capture's quick buttons shows a month with coloured dots (appointments, reminders, bills and income), the chosen day's list and your next appointments. It shows the appointments in the inventory file from the PC (from 60 days ago on), reminders from Coming up, and bills and income due in the next two weeks. **Add an appointment** (what, day, times, where, case, notes, questions, things to bring), or tap one to change or delete it. These go to the PC with your next **Send to PC** (OpenSafe 2.57 or later): new ones are added once, a change only wins if it's newer than the last change on the PC, and a change to an appointment since deleted on the PC is left out.
- **Speak instead of typing on the phone:** every box for writing in Capture (call notes, item notes, appointment questions and so on) has a microphone button. Tap it, speak, and tap again to stop; the words are added to the box. Where the phone's Chrome can do this on the phone itself (it then asks once to download English, after which it works offline and nothing you say leaves the phone), that's used. If it can't, it asks before using Chrome's online speech service, which sends what you say to that service (Google's, for Chrome) to turn into words; say no and the button does nothing. Which of these your phone offers depends on its Chrome version, and this hasn't been tried on your phone yet.
- **Home-screen shortcuts:** once Capture is installed, long-press its icon for **Scan a label**, **Scan a letter**, **Spending receipt** and **Log a call** (on Android; how many show depends on the launcher).
- **Sell an item:** **More → Sell…** on an item's page drafts an advert title and description from its details (brand, model, condition, when and where bought, parts in the set, receipt and manual), and saves its photos to a folder for uploading. It never includes your notes, serial number or price paid.
- **Insurance claim pack:** select items, or use **More → Insurance claim pack…** on an item, to get one PDF for your insurer. It has a cover page with the incident details and totals, then every photo, serial numbers, purchase details and receipt photos for each item. Receipt PDFs are added at the end.
- **Receipt reading:** click **Read receipt** on a receipt photo to fill in the shop, date and price paid. It uses Tesseract OCR and runs offline on your PC, so nothing is uploaded.
- **Reports:** a printable PDF inventory for your insurer, with photos. **Import & backup → Export CSV…** gives a spreadsheet for Excel.
- **Password protection and vault:** AES-256 encryption of everything, a recovery key, and a PIN-protected vault for sensitive items and files.
- **Backups:** a copy of your item list every day, kept for 30 days, plus a full backup (with photos and documents) to any folder or USB stick, and restore.
- **OpenSafe Capture:** an offline phone and tablet app for adding items with photos, imported on the PC from one file.
- **Inventory on your phone:** a read-only, passphrase-encrypted copy of your PC inventory you can search on your phone, with any documents you choose (see Documents and Data).
- **QR labels:** print A4 sheets of 21 labels (63.5 × 38.1 mm, Avery L7160 size). Scanning a label on the phone opens that item. Print one label from an item's page with **More → Print QR label…**.
- **Scan a label to update an item:** in Capture, tap **Scan an item's QR label** to move it, lend it (with the person's phone or email and a due-back date), mark it returned, needing repair, in repair, repaired, sold, lost or got rid of, or add a note. The changes go to the PC in your next export.
- **Scan a room:** in Capture, point the camera round a room and it recognises everyday things (TVs, laptops, sofas, fridges, bikes and more) and makes a draft item for each, with photos. Runs on the phone, offline after a one-time download.
- **Barcodes:** scan a product barcode with the phone camera, or type it in. On the PC, **Look up** fills in the product name and brand from UPCitemdb (free, about 100 lookups a day and 6 a minute, needs the internet).

## Documents and Data

Two places for files that aren't about one item.

- **Documents** is for important letters and papers: bills, bank and pension letters, medical and legal letters, certificates. Each document has a title, type, who it's from, the date on it, a reference, notes and tags, and any number of files (for example each page).
- **Data** is for anything else you want kept safe: saved emails (.eml or .msg), PDFs, Word and Excel files, photos and so on. Each file becomes its own entry, which you can put in a folder. An .eml or Outlook .msg email gets its subject, sender and date filled in, and its message is shown on its page.

Adding: **Add document…** or **Add files…**, or drag files anywhere onto the Documents or Data page (or onto a document to add more pages). In Documents, all the files you choose become one document, and OpenSafe asks for its details. Programs and scripts (.exe, .bat, .js and so on) can't be stored, because opening one could run it. Each file can be up to 500 MB.

**Scanning paper letters:** use **Scan → Scan a document** in OpenSafe Capture on your phone (see below). Each scan arrives as one PDF in Documents.

**Search:** OpenSafe reads the words inside the files on this PC, with no internet, in the background after you add them, so the search box finds words in letters, not just titles. It reads:
- PDFs (and scanned PDFs with no text, by reading the page picture);
- photos and scans of pages (JPG, PNG, WebP, BMP);
- Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and OpenDocument files;
- emails (.eml and Outlook .msg), web pages, RTF and plain text.

It can't read old .doc/.xls files, handwriting or videos; those are stored but only their details can be searched. Reading is automatic, so a poor photo can give mistakes. **Show the words found** on a file shows what was read.

**Key points:** when OpenSafe reads a letter you received, it picks out the sentences that matter and shows them in a **Key points** box on the letter, under the letter on its case's **Timeline** and **Chronology**, and as **What they've said** in the case summary (and the summary PDF and bundle front pages): **Decision** ("we have decided…", "your claim has been refused / upheld…"), **Money** (amounts with what they're for), **Level or percentage** (a tariff level, a band, a percentage), **What they want from you**, **Reply or act by** (with the date), **Happening on a date** (an assessment, a hearing, payments starting) and **Your right to challenge it** (with the time limit, such as "within one month of the date of this letter"). Each point is the letter's own sentence, so you can check it. It works offline by the wording, so it can miss something worded unusually or pick up a sentence that isn't a decision: **Hide** a point that's wrong (it stays hidden; **Show** brings it back). Letters you sent and phone calls don't get key points, and nor do your own guides and notes: a document gets them when it says who it's **From** (and that isn't you, the name in your letter settings), or when its words look like a letter ("Dear …" with "Yours sincerely/faithfully" or a reference). On any document, **More → Don't read key points from this** or **Read key points from this** overrides that (also **Not a letter? Don't read key points from it** on the Key points box). Letters already in OpenSafe are looked at again when it next opens.

**The secretary (an AI on this PC):** **Settings → Secretary** sets up an AI model that runs on your own PC through **Ollama**, which is free (Windows 10 22H2 or newer; with an NVIDIA card, drivers 551.61 or newer). Your papers are never sent over the internet: OpenSafe only talks to Ollama on this computer (127.0.0.1), and refuses Ollama's cloud models. Steps: **Get Ollama…** (install it; it starts with Windows), choose a model (**Llama 3.1 8B**, 4.9 GB, recommended; or **Qwen3 8B**, 5.2 GB; or **Qwen3 4B**, 2.5 GB, quicker but less careful) and **Download it** once, then tick **Use the secretary**. Then:
- On a letter or file, **Secretary → Explain this letter**: what it is, what they decided, any money, what they want and by when, your options and time limits, and anything worth asking about. **Save in its notes** keeps the explanation with the letter.
- **Secretary → Draft a reply…**: choose what the reply should do (ask them to explain, ask them to look at it again, send what they asked for, complain about a delay, accept it, ask for the information they hold about you) and any points to make. It writes the middle of the letter from that letter and the case's timeline, then **Put it in a letter** opens it as a new letter for you to check, change and send. Anything it isn't sure of is in [square brackets].
- On a case, **Secretary → Brief me on this case** (where it stands, decisions and amounts, what's outstanding on both sides, dates coming up, anything inconsistent) and **What should I do next?** (steps in order of urgency, with dates).
- **Ask the secretary…** answers any question from your papers, and also from the items and projects the question is about (see below).
Each answer opens in **its own window**, so you can carry on using OpenSafe while it reads; its taskbar button flashes when it's ready, and you can have several going. Every answer has [1], [2] numbers: click one to open that letter in OpenSafe; the papers it read are listed underneath. A drafted reply has **Put it in a letter**, which opens it as a new letter in OpenSafe for you to check and send. It can take from a few seconds to a minute or two, depending on your PC. It can get things wrong, so check what it says against the letters, and it isn't legal advice (Citizens Advice, the Veterans Welfare Service or a welfare rights adviser can help with that).

**Calendar** (Home → Calendar): a Monday-to-Sunday month grid of everything with a date: appointments you add (day, optional start and end time, place, case, notes), "Happening on a date" key points found in your letters (assessments, hearings) unless you've turned that letter's date into an appointment, every reminder (warranties, MOTs, renewals, replies due, case and project steps, award reviews and payments, statements), and your bills and income from Bills & income on the days they fall. Tick or untick each kind at the top (remembered). Click a day to list it on the right; click anything to open it (an appointment opens to edit). **Month / Week** switches to a week of 7am–10pm columns: timed appointments are blocks at their times (side by side when they overlap), everything without a time sits at the top of its day, and clicking an empty half-hour adds an appointment there. An appointment can also hold **my questions** and **to bring** (one a line). **Print…** saves the month (A4 landscape, a box for each day) or the week (a list by day, with lines for notes) as a PDF to print, with only the kinds ticked. **Suggest…** (in a saved appointment, when the secretary is on) has the secretary read the letter it came from and the latest letters and timeline in its case, and suggest questions to raise and things to bring, each pointing to the letter it came from; untick any you don't want and the rest are added to the appointment's questions and list (anything already there isn't added twice). Check them against the letters: it can get things wrong. **Appointment pack…** (in the appointment, or under it on the day) makes one PDF to take along: a front page with when and where, your questions with lines for the answers, a tick list of what to bring, the key points of the letter it came from, the latest events in its case, and space for what was said afterwards, then the letters you tick (the one it came from is ticked), with page numbers. Appointments show in Reminders from 7 days before unless you untick that. **Export…** saves the next 12 months of the kinds you choose as an .ics file for Google Calendar, Outlook or a phone; timed appointments carry their time and place and a reminder an hour before, other dates are all-day. Each entry has a fixed ID (UID), but how a calendar treats a re-import varies and hasn't been tested here, so importing into a separate calendar you can clear and re-import is the tidy way. It is a copy, not a live link: export again after changes.

**Inbox** (Paperwork → Inbox): documents added from now on that come from someone else (not letters you wrote or sent, phone calls, bank statements, or Data) wait here, newest first, with a count in the menu and on Home. If the secretary is set up and Ollama is running, it reads each one in the background, one at a time (when OpenSafe opens, every 10 minutes, and soon after new letters are added; it waits while you're using the secretary yourself), asking the model for a fixed set of answers in JSON: a short summary, what to do (nothing, reply, send something, pay, phone them, go to an appointment, keep for records), the date to act by with the letter's own words (dropped if it isn't a believable date for that letter), which of your cases it belongs to (only a case you already have), and whether it needs a reply, in which case it also drafts the reply from the letter and the case's timeline. Each card then has **Done** (out of the Inbox, still in Documents), **Remind me by…** (sets the letter's Reply or act by date), **Put in [case]**, **Use the draft reply** (opens it in a new letter to check and send), **Write a reply…**, **Open**, and **↻** to read it again. Without the secretary, the offline key points show instead. A letter it couldn't read is tried again the next day. Check what it says against the letter: it's an AI on your PC, and it can be wrong.

**What I need to prove** (a tab on every case): list the points you need to show, for a tribunal, a review, a complaint, CMS or your MP (for example "My income is my pension, not my Army salary"), and link each to the letters that back it up, with the words that show it. Each point shows how many letters back it, or **No evidence yet**, and the tab shows how many are backed up. **Find letters that might show it** looks through the case by the point's words (and by meaning, when Ask by meaning is on) and shows the passages; **Link, with these words** links the letter with that passage. **Link a letter…** lets you tick letters yourself and paste the words. Points can be edited, moved and deleted. In the case's **Bundle PDF…**, tick **What I need to prove** to put a table at the front: each point with the document numbers in that bundle and the words, and **No evidence yet** where there's none. It's your own list: OpenSafe doesn't judge whether the evidence is enough.

**Projects, and the Plan tab on cases:** **Home → Projects** (or **New → Project…**) is for anything you're working through: restoring a boat, house plans, a garden, a move, a big decision. A project has a name, a kind and what you want to end up with, and you can link the **items** and **documents** that go with it (**More → Link items… / Link documents…**). Every case has the same tools on its **Plan** tab, next to Timeline and Chronology. The four tools:
- **Mind map**: the project in the middle, its parts around it. Click a bubble to choose it, then **Add branch** (several at once, one per line), **Rename**, **Done**, **Add a step for it** or **Remove**. Drag bubbles to arrange them. Keys: Tab adds a branch, Enter renames, Delete removes. A bubble shows how many of its steps are done.
- **Pros & cons**: **Weigh up a choice…** ("Repair the engine or replace it?") with its options. Give each option pros and cons, and how much each matters (small, medium or big: 1, 2 or 3). The score adds the pros and takes away the cons; the best score is marked, and **Choose this** marks your decision.
- **Steps**: what to do, with a date, a rough cost and who's doing it. Steps with a date show in **Reminders** (overdue ones too). Ticking a step with a cost adds that cost to **Spent**; unticking takes it off again.
- **Budget & notes**: the budget, what the steps add up to, what's been spent and what's left (with a warning when the steps come to more than the budget); a list of spending; and notes, saved as you type. On a case it also shows the case's money from Money.

With the secretary set up, it helps on each tool: **Suggest ideas** (branches for the chosen bubble), **Break into steps** (for a bubble, or **Break a goal into steps…**), **Suggest pros and cons** (pros, cons, and things to check before deciding, which can be added as steps), and **Secretary → What am I missing?** and **What should I do next?** for the whole plan, in their own window. Suggestions come up as a list to tick, so nothing is added unless you choose it. For plans it may use general knowledge as well as your plan, so it's told never to state prices, laws, grants or safety rules as facts, and to say what to check and who with. **Photos** (projects): add photos and videos (before, during and after), give each a caption, and say what it's about: the whole project, a part of the mind map or a step. The bubble or step then shows a camera with how many. **Payments from Money**: in **Money → Transactions**, tick payments and choose **Add to a project…**; they're listed under **From Money** on the project's Budget & notes and count as Spent, so nothing is typed in twice (the project shows on the transaction, and clicking it opens the project). **More → Print or save as PDF…** (on a case's Plan tab, **PDF of the plan…**) makes a PDF: the mind map drawn and as a list, the choices with their scores, the steps (overdue ones in red), the money including bank payments, the notes, and up to 30 photos made smaller to fit. **More → Copy the plan as text** copies the whole plan.

**What OpenSafe reads from a letter:** once it has read a letter's words, the letter's page shows **OpenSafe read this letter. Tick what to use:**
- **From**, **Dated** and **Reference**, when they're empty.
- **Reply or act by** a date, with the sentence it came from so you can check it: "please send … within 28 days of the date of this letter", "you must do this within one month", "return the form by 12 December 2026". "Within…" is counted from the date on the letter (the day it reached you isn't known), so check it against when it arrived. "Working days" skip weekends but not bank holidays. It only suggests a date still to come, only for letters you received (not ones you sent or calls), and only when the sentence asks you to do something, so "your payment is due by…" or "valid until…" aren't taken.
- **Put it in the case…** when its reference (or a reference in its words) is the same as letters already in one case. If two cases share that reference, nothing is suggested.

Untick anything that's wrong and click **Use ticked**, or **No thanks**. Either way it isn't asked again for that letter. Letters waiting for you to check show a dashed **Reply by …?** or **case?** pill in Documents, and Home's **Needs you** says how many there are and opens the soonest. Letters already in OpenSafe are looked at again when it opens, and when you add a case or a reference. It matches words rather than understanding them, so check before you use it. Nothing is sent anywhere.

**Runs out on:** documents and Data entries can have a date they run out (passport, driving licence, MOT certificate, membership card, policy schedule). **Edit details → Runs out on**, or tick it when OpenSafe reads it from the words ("Date of expiry", "Expiry date", "Valid until", "Valid to", "Renewal date", including the "12 MAR /MARS 30" style on UK passports). It shows in Reminders 60 days before (or earlier, if your reminder setting is longer) and stays for 60 days after; tick **Renewed** to stop it.

**Emails from Gmail or Thunderbird:** **Import & backup → Emails from Gmail or Thunderbird** (or **More → Import emails from a mailbox file** in Documents or Data) reads a mailbox file (.mbox). For Gmail, get one from Google Takeout (takeout.google.com, Mail only), unzip it and choose the .mbox file. Every email is listed with its sender, date and Gmail labels: type a sender, subject or label and/or a date to narrow it down, tick the ones to keep (or **Tick all shown**) and choose Data (the Emails folder) or Documents. Each becomes its own entry with its attachments and searchable words; emails already in OpenSafe are skipped. Outlook can't make .mbox files: drag Outlook emails onto Documents or Data instead.

**Receipts linked to items:** when a receipt, order confirmation or invoice mentions something you own (its serial number, barcode or model, or every word of its name), OpenSafe offers **Link it to …** so the receipt shows on the item and goes in claim packs. A one-word name like "Drill" isn't matched on its own, because it would match too much.

**Space used:** **Tools → Import & backup → What takes up space…** shows the space used by item photos, receipts and manuals, Documents, Data, places and the automatic daily copies, and the 40 biggest files with what each belongs to. Click one to open it.

**Reading files inside OpenSafe:** click a file to show it in the preview box, and double-click it (or click **View**) to read it without leaving OpenSafe:
- **PDFs:** every page, with zoom;
- **emails (.eml and Outlook .msg):** the formatted message with its pictures, who it's from and to, and its attachments (open, save a copy, or **Keep in Data**). Pictures from the internet are never loaded, because they can tell the sender you opened the email. Links ask before opening in your browser;
- **Word (.docx):** headings, lists, tables and pictures, without the exact page layout;
- **Excel (.xlsx):** each sheet as a table (first 1,000 rows);
- **photos**, and the text of other readable files.

Emails, Word files and saved web pages are shown with scripts switched off. Use **Open in another app** to edit, print or see the exact layout. Old .doc files can't be shown inside OpenSafe yet; they open in Word.

**Details filled in for you:** after reading a letter, OpenSafe looks for who it's from, the date on it and a reference number, and offers them in a bar at the top of the document (**Use these** or **No thanks**). It only offers details for empty boxes, never changes anything without you, and can be wrong, so check them.

**Highlights and notes:** in the reader, **Highlight** turns on highlighting: drag over part of a PDF page to mark it (yellow, green, pink or blue), then add a note. Click a highlight to change or remove it; **Notes (n)** in the reader's bar jumps to each one. OpenSafe keeps the words under each highlight (on scans with no text, only your note), and search finds both. The document's page lists its highlights, and **Bundle PDF** can show them, with your notes listed under each document on the contents page. Highlights work on PDFs; your original file isn't changed.

**Cases:** put letters about one matter (say "CMS recalculation") in a case: tick them and choose **Move to ▾ → Put in a case…**, or type a case name in **Edit details**. **Paperwork → Cases** shows each case with its aim, senders, references and dates; opening one shows every letter, sent and received, as a timeline from oldest to newest, with **Print or PDF → Bundle PDF of the case…** and **More → Add documents to this case…**.

**Letters you sent:** tick **I sent this** in **Edit details** (the From box becomes To) and set **Expect a reply by** (or click 14, 28 or 56 days after the date on it). Until a reply arrives, the letter shows *Reply due* or *No reply since …*, and Reminders lists *No reply yet* once the date passes. A letter received later in the same case counts as the reply, or tick **Reply received**.

**Writing letters:** on a letter you received, **More → Write a reply…** starts a reply with their name, reference ("Your ref") and the date of their letter ("Your letter dated") filled in; **+ New → Letter…** (or a case's **More → Write a letter in this case…**) starts a blank one. Your name and address are asked for once and remembered, as is each organisation's address. The letter is laid out the UK way (your address top right, the date, theirs on the left, the subject in bold, *Yours faithfully* after *Dear Sir or Madam*, otherwise *Yours sincerely*) and saved in Documents as PDF and/or Word, marked **sent by me**, in the case, with an optional reminder if no reply comes within 14, 28 or 56 days. **More → Change this letter…** rewrites it and replaces the files. To print or post it, open the PDF; to email it, use **Save a copy…**.

**Complaints:** on a case, **More → Start a complaint…** (or **+ New → Complaint…**) sets out the stages of a complaint with their time limits: the DWP and Child Maintenance Service (then the Independent Case Examiner, then the Ombudsman through your MP), Veterans UK (Stage 1, Stage 2, then the Ombudsman), other government bodies, councils (then the Local Government and Social Care Ombudsman), banks and insurers (then the Financial Ombudsman), energy suppliers (then the Energy Ombudsman) and phone and broadband providers (then the Communications Ombudsman or CISAS), or stages of your own. Record when you started each stage and when they replied, and OpenSafe works out when their reply is due and the last day for the next stage; both go into Reminders. The rules come from each organisation's published guidance (linked on the complaint, with the date they were checked). Their final response letter should say what you can do next; if it differs, go by that. Working days are counted Monday to Friday, so a bank holiday adds a day.

**Subject access requests:** **+ New → Subject access request…** (or a case's **More** menu) writes a letter asking an organisation for a copy of the personal information it holds about you, and why and how it uses it (UK GDPR, Article 15). It's saved as sent, with the reply date (one calendar month, as the ICO counts it), and a complaint ladder in the case: follow up if there's no reply, then complain to the ICO within 3 months of your last contact.

**New case:** **Paperwork → Cases → New case…** (also **+ New → Case…** in the sidebar, **New case** on Home, **Documents → More → New case…** and Ctrl+K) starts a case before any letters are in it, with **What you want from it**, such as "CMS to use my pension and EDP, not my old Army salary", and notes. On a case, **More → Edit case** renames it or changes those; **Delete case** takes the name off its letters, calls and complaints, which all stay in Documents.

**Summary and chronology:** each case page opens with a **Summary**, worked out from what's recorded, nothing guessed or written by AI:
- who you're dealing with and the references, when it started and the latest entry, and what you want;
- how many letters were received and sent, and how many calls;
- how many of your letters they've replied to, and how long they take on average and at the longest;
- their missed deadlines (no reply by the date you expected, or a promise made on a call not kept) and late replies;
- your own deadlines that passed without being marked done, their latest letter, and the next date coming up;
- money in and out on the case.

**Chronology** (next to **Timeline**) is the same case as a table, one row per letter, call or complaint stage, oldest first: date, what, who, details (how it was sent and delivered, who you spoke to, what was promised) and a flag for each: replied (after how many days, and how late), no reply and how overdue, promise kept or broken, waiting. **Print or PDF → Summary & chronology PDF…** saves both as a PDF, for a tribunal, an MP's caseworker or an ombudsman. **Bundle PDF of the case…** puts them after the contents page, with each row's document number in the bundle.

**Ask the secretary:** one place to ask anything. **Ask the secretary…** is on Documents, Cases and Folders, in the Home quick buttons and in Ctrl+K; on a case it's **Secretary → Ask about this case…**. Type a question such as "what did CMS say about my pension?" or "when is the boat's survey due?", and choose to look in everything or in one case. OpenSafe finds the passages in your letters, files, call notes and highlights that match best (it also matches a few words that mean the same in these letters: pension, EDP, AFPS; pay, salary, income; decision, calculation; reconsideration, review, appeal; and for "what did they say" it puts their letters above yours). When looking in everything, it also finds the items and projects the question names (by name, make, model, place, registration or boat name, and for projects their name, aim and mind map). The secretary answers from those alone, in its own window, with [numbers] that open the letter, item or project each thing came from. If the secretary isn't set up, or Ollama isn't running, the same box shows the matching passages quoted, with who, when, the case and the file, and **Open**; **Show the matching passages here instead** does that at any time, without the AI. Everything runs on this PC.

**Ask by meaning** (Settings → Secretary, step 4; off until you turn it on): keyword matching only finds letters that use your words. With this on, a second, small model, **nomic-embed-text** (274 MB from Ollama's library; **Download it** in step 4), turns each passage of your papers into a list of numbers that stands for what it means, so **Ask** also finds passages that mean the same as your question in other words ("when will the money arrive" → "your first instalment lands in your bank on…"). It works through your papers in the background (a while after OpenSafe opens, every 15 minutes, and soon after papers are added or changed), pausing while you use the secretary, and shows how many papers are ready. Ask then puts the keyword matches and the meaning matches together (a passage found both ways comes first). Only the numbers are kept, in a file beside your data on this PC (not synced or in the daily copies), encrypted when password protection is on; your words aren't copied into it. Papers in the vault are left out. How well it finds things depends on the model: it hasn't been tried here on real letters with the real model yet (only with a stand-in), so if it brings up unrelated passages, tell me and the cut-off can be tuned.

**Phone calls:** **+ New → Phone call…**, **Paperwork → Cases → Log a phone call…** or **Documents → More → Log a phone call…** (or on a case, **More → Log a phone call…**, or on a contact, **Log a call**) records a call like a letter: who with, I phoned them or they phoned me, date and time, who you spoke to, the number, how long it was, their call reference, what was said and what they promised, with a date it should be done by. The date makes a reminder (**Promised on a call**) until you tick **Done**. Calls show on the case timeline with a phone icon, in statements ("On 27 October 2026 at 10:15, I phoned … and spoke to Sarah …"), and in case bundles as a page of their own. A call doesn't count as the reply to a letter you sent: that still waits for a reply in writing.

**Proof of posting:** for something you sent (**I sent this**), **Edit details** has how it was sent (Royal Mail Signed For, Special Delivery, Tracked, first or second class, email, an online form, by hand…), the tracking number, the day you posted it, the day it was delivered and who signed for it. **Expect a reply by** then counts 14, 20, 28 or 56 days from the delivery day (or the day you sent it). The letter's page shows it all, with **Track on Royal Mail** for Royal Mail numbers (it uses the link format Royal Mail publishes for linking to tracking results). Statements say how and when it was sent and delivered, and case bundles add a "How this was sent" page after the letter. Add the Post Office receipt or a screenshot of the tracking as files on the letter to include those too.

**Contacts:** **Paperwork → Contacts** keeps the organisations you deal with: name (and other names they go by, such as CMS), phone numbers, email, website, address, your reference with them, who deals with you, opening hours and notes. Each one shows how many letters, calls and letters sent are on file, and their cases. **In your paperwork, not in Contacts yet** lists the senders of your letters, with the phone numbers, email, website and address OpenSafe read from their letters. Your own address and phone number are left out, along with any address that appears in letters from three or more different senders, which is almost always yours. Check them, then **Add as a contact**. A contact missing a detail found in their letters shows **Add these**. **Write a letter** to a contact fills in their address and **Your ref**, and so does typing their name in any letter. Contacts go to the phone in the inventory file.

**Statements:** on a case, **More → Draft a statement…** writes a first draft of a numbered, dated statement: who you are, then each letter in date order (received from, or sent to), with the words you highlighted and your notes, and whether a reply came. "Document 3" means the third in a Bundle PDF of the case (oldest first, with a contents page). Edit it freely (paragraphs are renumbered when saved) and save it in the case as Word and/or PDF, with lines to sign and date. **More → Change this statement…** reopens it. It's a starting point in your words, not legal advice: courts and tribunals can ask for particular wording.

**Filling in PDF forms:** on a PDF's **⋯** menu, **Fill in this form…** lists the boxes a fillable form has, page by page, and suggests answers: your name, address, postcode, phone, email and today's date from your letter details, and anything you typed into a box with the same label in an earlier form. A filled-in copy is added beside the empty form, either still editable or with the answers locked in. Scanned or printed forms have no boxes to fill; Adobe XFA-only forms can't be filled here. Remembered answers are kept with your other data (encrypted when password protection is on).

**Filters:** besides Type (or Folder) and Sort, Documents and Data can be filtered by **From / to**, **Tag**, **Case** and **Sent** (sent by me, or waiting for a reply). Each filter appears once there's something to choose.

**Your sidebar:** five sections (Home, Things, Paperwork, Money, Tools). To change the order, hold a section down for a moment, then drag it up or down. Right-click a section to hide it; **Settings → Look & layout → Sections and pages** hides single pages, shows hidden ones again or puts everything back to the standard order. These are kept on this PC.

**Easier to use:** **Settings → Look & layout → Text size and movement**: four text sizes (Ctrl and + or − does the same, Ctrl and 0 goes back to normal); animations on, off, or matching Windows' Animation effects; and whether OpenSafe opens on the page you were on (each list also remembers its sort and filters). After deleting or changing something (an item, a document, a category, a bill, a goal), the message at the bottom has **Undo** for 10 seconds, and **Ctrl+Z** undoes the last change for up to a minute, as long as nothing else has changed since. Changes that remove a file from your PC can't be undone this way, so those still ask first.

**Drag files out:** in Documents and Data, drag the arrow at the end of a row (or beside a file in an entry) to your desktop, a folder or an email to copy the file there. Windows does the copying from a temporary copy that's removed when OpenSafe closes.

**Add a folder:** in Documents or Data, **More → Add a folder of documents (or files) from the PC…** (or drag a folder in) adds every file in it and in the folders inside it, each as its own entry, with the folder names kept. Your files stay where they are. Files already in OpenSafe, and the same file twice in the folder, are left out; Windows' hidden files (Thumbs.db, desktop.ini, Office's ~$ files) are skipped. Up to 1,000 files at a time.

**Watch a folder:** **Import & backup → Watch a folder** takes anything saved into a folder you choose (your scanner's folder, or one you save emails and downloads into) and adds it to Documents (each file its own document) or Data, once the file has finished saving. Each file is then moved into an **Added to OpenSafe** folder inside it; a file that's already kept is just moved. Temporary files (such as unfinished downloads) are left alone, and while OpenSafe is locked or closed, files wait. The folder is set per PC.

**Items from order emails:** open an order confirmation email (.eml or .msg) in Data or Documents, then **More → Make items from this order…**. OpenSafe reads the shop, order number, date and the things bought with their prices; check each line (shops lay their emails out differently), choose a category and place, and each ticked line becomes an item with the email saved on it as a PDF receipt and linked back to the email.

**Monday summary:** on Mondays between 8am and 9pm, once a day, a Windows notification lists what's due that week and the letters still waiting for a reply. It comes when you open (and unlock) OpenSafe, or, with **Keep reminders running** on, from the tray check every 30 minutes. With password protection on, it gives counts, not names. Turn it off, or see it now, under **Settings → Monday summary**; the tray menu also has **Show this week's summary**.

**If something happens to me:** **Import & backup → If something happens to me** makes one locked file for your next of kin: a letter from you, where things are, people to contact, your insurance policies, items worth more than an amount you choose, and the documents you tick (copied into the file, up to 80 MB). It's a web page that opens in any browser (Chrome, Edge, Firefox or Safari, on a computer or phone) with nothing to install and nothing sent over the internet, once the passphrase is typed. It's encrypted with AES-256-GCM, with the key made from the passphrase by PBKDF2-SHA256 (600,000 rounds); without the passphrase it can't be read, so give the passphrase to them separately and keep a copy. OpenSafe remembers your choices, never the passphrase. The file is a snapshot: make a new one when things change.

**Bills & budget:** the **Money** section of the sidebar, for money in and out.
- **Import bank CSV…**: choose your bank from the list (Starling, Nationwide, NatWest, Monzo, Barclays, or Other bank), then the CSV file you downloaded from it. You see the date range and the first rows before anything is added. Each bank's layout is checked by its column headings: if the file doesn't match (the bank changed its export, or you picked the wrong bank), nothing is guessed. You choose which column is the date, description and amount, and OpenSafe remembers that for next time. Dates are read day first (01/08/2026 is 1 August). Transactions already imported are skipped, so overlapping statements are fine, and **More → Imports** takes an import back.
- **PDF statements** work too, including scanned ones (read with text recognition). OpenSafe finds the table by its headings (Date, Description, Paid out / Paid in or Amount, Balance) and where they sit on the page, copes with the date printed once per day, descriptions over two lines and dates without a year (taken from the statement date), and **checks every row against the running balance** printed on the statement: the preview says how many rows add up, and lists any that don't, so a misread figure can't slip in unnoticed. A statement without a running balance can't be checked, and the preview says so. A PDF with a password asks for it; the password isn't saved. Because a PDF's descriptions differ from the same bank's CSV, a PDF covering months you've already imported is matched on date and amount, so nothing is added twice.
- **Several statements at once**: choose several files, or **Choose a folder…** to read every CSV and PDF in it (and folders inside it). Each file is checked and imported separately, so one can be taken back on its own.
- The bank layouts come from accounting tools and exports people have shared, not from the banks, which don't publish them. The heading check is there so a change at the bank can't put wrong figures in.
- Account numbers are never kept: account and sort-code columns aren't read, and long numbers in descriptions are shortened to their last four digits.
- **The Money pages** (2.49): **Today** (what you can safely spend each day until payday, what's due this week, this month's money in, bills paid and everyday spending, everyday spending by category against your usual or your limit, the latest payments, anything needing a category, regular payments found, and tips); **Transactions** (quick filters: **Needs a category**, **Last 7 days**, **Bills**, **Money in**; plus search, category and month); **Bills & income** (your regular payments, then **the next 6 weeks** with your expected balance); **Budgets & goals** (a monthly limit for each category, typed in next to what you usually spend and what's gone this month, with **Set them to what you usually spend**, rounded up to £5; then savings goals); **Save more** (your spending habits, tips and things to cut or check); **Reports** (any month's money in and out by category, the plan, charts, month by month, net worth and debts). Links and bookmarks to the old pages open the new ones.
- **Benefits & pensions** (Money): each award (benefit, pension, compensation or other) with its amount, how often it's paid (weekly to yearly, or one payment), optional parts (one per line, "name £amount"), award start and end, review date, reference, case and notes. With **words on your statement** (e.g. "DWP PIP"), each payment due from the first one found (or the date you give) to 3 days before your latest statement is checked: ✓ arrived within 5 days at the award amount, ≠ arrived at a different amount, ✗ not found. If the latest payment is a different amount, it suggests updating the award. Reminders: the review (60 days ahead), the end of the award (90 days ahead), and a payment not found (for 45 days). Income in Bills & income whose name looks like a benefit or pension (DWP, PIP, Universal Credit, Veterans UK, AFCS, GIP, AFPS, state pension…) is offered as a one-click start. **Count it as regular income in Bills & income** (on by default) keeps a matching income there for Today and the forecast, updated when the award changes and removed when it's deleted, so it's never counted twice.
- **Income and expenditure statement** (Money → More): your monthly income and spending, averaged over the last 3, 6 or 12 whole months your statements cover (a month counts once the statements reach within 2 days of its end), grouped into Home and bills, Living costs, Travel and Other, with savings and moves between your own accounts kept apart, what's left over or short, your regular bills (as monthly amounts), your debts (from Net worth and debts), your name and address from the letter settings, the accounts used, and a line to sign. It shows the totals before you save. Saved as a PDF, and if you tick it a copy goes in Documents (as sent, in the case you choose). It's OpenSafe's own layout, not an official form such as the Standard Financial Statement.
- **Export** (Transactions → More → Export this list as Excel… / CSV…): exactly the list as it's filtered (month, quick filter, category, search, account), oldest first, with date, account, description, category (or the split), amount, money in, money out, the regular payment, case, project and note. In Excel, amounts are numbers in £ and the top row stays put; in the CSV, text a spreadsheet would run as a formula starts with an apostrophe.
- **Search everything** also finds payments: every word must be in the description, note, category or account, or type an amount (45.99 or £45.99). Click one to see or change it; **See them in Transactions** lists them all.
- **Statements in your watched folder**: a CSV or PDF saved into the watched folder that reads as a bank statement (it's tried against each bank's layout; PDFs need 3 or more rows, and scanned PDFs aren't read for this) is kept in Documents as a Bank statement and offered on Money → Today and in **Import a statement → Use them**. **Not now** clears the offer (they stay in Documents).
- **Ask about my spending** (Save more → Ask the secretary): the secretary is also given the payments your question names (a shop, a payee or category, a month or a year), with the count and totals by month worked out by OpenSafe, so its answer quotes real dates and amounts.
- **Change a transaction**: in Transactions, click a description to change its date, amount (in or out), description or note, tick **Ignore the balance read from this row** if a balance was read wrongly, or **Delete** it. Ctrl+Z undoes it for a minute. It's matched to your bills again afterwards, and it shows **edited**.
- **Dates that look wrong**: after an import, any row dated more than about 13 months from the middle of that statement, or more than 3 days in the future, is listed with **Fix**.
- **Tidy names**: bills and income found in statements are named without bank wording ("Bank credit", "Direct debit", "Card payment to"…), card numbers or reference codes. Bills & income offers to tidy names you've already added; they're still matched to your payments in the same way.
- **Import a statement** reminders: when an account's latest statement is a month old (accounts used in the last 4 months; payments from your phone don't count), it's in Reminders and Home. Clicking it opens **Import a statement**. Turn it off for an account under **More → Budget settings → Remind me to import**.
- **Money on your phone**: each inventory file sent to OpenSafe Capture carries the money figures, and Capture shows a **Money** card on Home: safe to spend a day (shared over the days left until payday, counted on the phone), the next bill, and on tapping it the bills and income due in the next two weeks, spending against your limits this month, and up to three tips. It says when it was worked out and which statements it's from; spending since then isn't counted until you import a newer statement and send a new file.
- **Safe to spend**: your balance at the end of your latest statement (current accounts counted in the forecast), plus income and minus bills due before your next payday (the next date of any regular income; without one, the end of the month), minus your buffer, and minus your usual everyday spending for the days since the statement, shared over the days until payday. It's an estimate: if the statement is more than 10 days old it says so, and if it's more than 6 weeks old it asks for a newer one instead. An account is left out (and named, with **see its payments**) when its latest balance is a month or more older than its latest payment (often a date read wrongly), or its statements stop 6 weeks or more before your other accounts'. The same goes for the six-week forecast and the run-short warning. When your statements don't reach this month yet, Today shows the latest month they cover.
- **Categories for bills found in your statements**: a found bill with no category gets one from its name (rent, landlord, letting agent or mortgage → Rent or mortgage; council → Council tax; insurers → Insurance; gyms → Hobbies; car finance and breakdown cover → Car and bike; nursery, childcare and child maintenance → Children; and the well-known shops and companies), shown as a guess you can change before adding it. Money in goes to Income. Once a bill has a category, its payments with no category get it too.
- **Categories**: choose one for a transaction and OpenSafe offers to do the same for every payment like it, now and in future imports. Set monthly limits under **More → Categories and monthly limits**. **This month** shows money in, money out, what's left and each category against its limit. Transfers to savings or between your accounts aren't counted.
- **Well-known shops**: payments to well-known UK shops and companies get a category on their own: supermarkets (Tesco, Sainsbury's, Asda, Morrisons, Aldi, Lidl, Co-op food, Waitrose, Iceland, M&S food…) go in **Groceries**; their petrol stations ("TESCO PFS", "ASDA PETROL") and Shell, BP, Esso and the like, trains, buses, Uber and parking in **Fuel and transport**; and others in **Eating out**, **TV and subscriptions**, **Phone and internet**, **Energy**, **Water**, **Car and bike** (DVLA, Halfords…), **Home** (B&Q, Screwfix, IKEA…), **Clothes**, **Pets**, **Health** and **Hobbies**. Your own rules come first, a category you've chosen is never changed, money coming in (refunds) is left alone, and if you've renamed or removed one of those categories those shops are left without one. Payments already imported with no category are filled in once, when OpenSafe next opens.
- **Bills & income**: your regular payments, how often and when next. With **words to look for**, imported payments are matched to the bill, its next date moves on, and if the amount changed the old price is kept, so you can see a bill went up and by how much. A **contract end** date gives you a reminder to check the price.
- **Plan**: your regular income (as a monthly average), minus each category's limit or the bills filed in it (whichever is more), minus what your savings goals need each month, gives what's **not planned yet**. Each line shows plan against actual for the month, and **Month by month** shows money in, out, saved and left over.
- **Savings goals**: a target, and optionally a date. With a date, OpenSafe works out the monthly amount needed (what's left, spread over the months to go, counting this one) and compares it with what you've put in over the last 3 full months: on track, behind, or just started. Add money by hand (a minus for money taken out), tick transactions and choose **Put towards a goal…**, or give the goal **words to look for** so matching transfers are counted when you import.
- Categories can be **Savings**: money going to them counts as saved, not spent. **Transfer** categories (between your own accounts) count as neither.
- **Coming up**: with a statement that has a balance column, your expected balance day by day for six weeks: the latest balance of your current accounts, plus regular income, minus regular bills, minus your everyday spending (your average over the last 3 months, not counting bills, savings or transfers; you can turn this off). **This month** warns you if it could drop below £0, or below an amount you set, and when. Without a balance, it lists the next six weeks of bills and income.
- **Found in your statements** (on Bills & income; it only shows when something is found): payments that repeat at a steady gap (weekly to yearly; 3 times, or twice for yearly and six-monthly ones) but aren't bills or income yet. Payments are grouped by who they're to or from, ignoring numbers and references that change each time. Monthly ones should land within about 6 days of the same day each month; one payment moved by a weekend or bank holiday (or one missed) is allowed when there are 4 or more. Whether a payment has stopped is judged from the end of that account's latest statement, not today, so older statements still count. Add the ones you want, or mark one "Not regular" so it isn't suggested again. Mark a bill as a **subscription** to see all of them with their yearly cost.
- **Yearly and occasional bills** (on Plan): quarterly, six-monthly and yearly bills, what to put aside each month for them, and how much should be put aside by now.
- **Carry over**: tick it on a spending category and what's left at the end of the month is added to next month's limit, and overspending is taken off it, counting from the month you turn it on.
- **Budget settings** (More): start your budget month on the day your income arrives (payday to payday), with the Friday before or Monday after if it falls on a weekend; the run-short warning amount; and each account's type (current, savings or credit card; only current accounts are in the forecast).
- **Worth a look** (This month): categories at 85% of their limit or over, unusual payments (more than 2.5 times the usual for that payee, with at least 3 earlier payments to compare), price rises in the last 30 days, and the run-short warning. The same appear after an import, and in the **Monday summary** (as a count only, with password protection on).
- **Split** a transaction across categories (the ⋔ button by its category): the parts must add up to the total.
- **Charts** on the Plan: money in and out for up to 12 months, and spending by your 5 biggest categories over 6 months (with a table view); the expected balance on Coming up; and net worth over time.
- **One amount for everyday spending** (More → Budget settings): instead of a limit per category, plan your monthly bills, yearly bills (as a monthly set-aside) and savings goals, and give everything else one amount, with a meter on This month.
- **Net worth & debts**: bank balances from your statements, savings, ISAs, pensions, property and anything else you add, your belongings' value from Items (you can leave them out), minus debts. Noted once a month to show over time.
- **Debts**: credit cards, loans and overdrafts with interest rate and minimum payment, when each is paid off and the interest it costs, with an extra monthly amount and the order (highest interest first, or smallest balance first). When one is cleared its payment goes to the next. Interest is estimated monthly at the yearly rate ÷ 12; cards usually charge daily and their minimum falls as you pay, so treat the dates as a guide and update balances from your statements.
- **Your spending habits** (on Ways to save): learned from your whole months of statements (up to the last 6), everyday spending only (bills, transfers, savings and money towards goals are left out), and worked out again with every import: **a usual month** for each category (the middle month, so one odd month doesn't skew it) with this month so far when your statements reach into it, **where it goes** (the places you spend most, with visits a month and the average a time), and how much goes in the week after money comes in and at weekends. **Tips** follow from these, each with the sum it's based on: eating out and takeaways (4 or more times a month and £40 or more), lots of food shops with small top-ups, most spending in the week after payday (40% or more), weekends (50% or more), a category on course for more than 20% over its usual this month, and one place taking 20% or more of your everyday spending. **Not for me** hides a tip for three months. **Ask the secretary → Ideas for saving more** (or **Ask about my spending…**) gives the secretary these figures, with what's left over, bank charges, rising categories and your bills, and it answers in its own window. It's told to use only these figures, to show how each saving is worked out, not to name or recommend banks, cards, loans or other products, and to point to MoneyHelper (free, government-backed guidance), or Citizens Advice or StepChange for debt.
- **Ways to save**: looks through your imported statements (the last 90 days) for money you could save, each with what it's worth a year: possible **double charges** (the same amount to the same place within a day, £10 or more), **bank charges and interest**, **small spending that adds up** (places you pay 6 or more times, £15 or less a time), **categories going up** (last 3 months against the 3 before, with a one-click limit), and **bills and subscriptions to review**, price rises first. **Paying twice?** lists two regular payments to the same place, the same subscription paid from two accounts in the last two months, and two services doing the same job (two TV streaming services, two music services, two cloud storage plans, two breakdown covers, two phone insurances), with the most it could save a year. These may be on purpose; they're things to check. "I've cancelled it" (after you've cancelled with the company) takes the bill out of your plan and counts the saving; "Keep" hides it for six months. It also shows how much was left over each month, and turns a saving into a savings goal. It uses only your own statements, not other companies' prices.
- A bill with a **contract end** date gives a reminder four weeks before ("Look for a better deal") as well as on the day.
- **Cases**: tick transactions and **Add to a case…**; the case page then shows the money in and out on it.
- **Receipts from your phone**: receipts photographed with **Spending receipt** in OpenSafe Capture arrive with your next import from the phone. Each picture goes into **Data → Receipts**. A **cash** receipt becomes a transaction in a **Cash** account, with its category and note. A **card** receipt is matched to the payment with the same amount from a day before to 4 days after the receipt's date, either straight away if that statement is already imported, or when you import it. The transaction then shows **Receipt**, which opens the picture. If two payments of the same amount fall in that window, it takes the one nearest the receipt's date, so check it. If you also count cash machine withdrawals as spending, cash receipts count that money twice: put withdrawals in **Transfers** to count only the receipts.

**Same file twice:** adding a file that's already kept (exactly the same file, in Documents or Data, or in the vault while it's unlocked) asks first: **Skip those** or **Add anyway**.

**Bundle PDF:** tick letters (or Data entries) and choose **Bundle PDF…** (also on right-click and a document's **More** menu) to get one PDF for an MP, a solicitor, a tribunal or an appeal. They go in by the date on each one (oldest or newest first; undated ones last), with a contents page at the front (date, who from, title, reference and the pages each one is on) and *Page 3 of 40* on every page. PDFs and photos go in as they are; emails (.eml and .msg), Word and Excel files are turned into pages. Pictures from the internet in emails are never loaded. Anything that can't go in a PDF (such as videos) is listed on the contents page as not included. **Hide private details** (in the same window) blacks out what you tick (National Insurance numbers, bank sort codes and account numbers, card numbers, phone numbers, email addresses) and any words you type, such as names. Words are found in each page's text or, on scanned pages, by reading the page on this PC. Every page is then redrawn as a picture, so hidden details can't be copied out of the PDF; your own copies aren't changed. It tells you what it hid. Always check the PDF before sending: things can be missed, especially handwriting or faint scans. Typed words aren't saved.

**Documents on your phone:** right-click a document or Data entry (or tick several and use **Move to ▾**, or a document's **More** menu) → **Keep a copy on my phone**. The next time you use **Phone app → Save inventory for phone**, they go in the same encrypted file, as page pictures, so they can be read offline in Capture under **Items → Documents**, searched by the words in them, and opened from a linked item. Up to 40 pages per document and 300 in all, as they were when the file was saved. Vault entries only go when the vault is unlocked and **Include vault items** is ticked.

**Reply or act by:** give a letter a date to reply by and it shows in **Reminders** until you tick **Done**.

**Privacy:** with password protection on, the files and the words read from them are encrypted like everything else. **More → Move into the vault** puts a whole document or entry behind the vault PIN; while the vault is locked it's hidden and left out of search. Deleted documents and data stay in their own bin for 30 days. Backups include them.

## Reminders in your calendar

**Reminders → Add to my calendar…** saves a calendar file (.ics) of the next 12 months' reminders (warranties, MOT, tax and service dates, things due back, insurance renewals, letters to reply to or waiting for a reply), each as an all-day event with an alert at 9am the day before. Import it into Outlook (File → Open & Export → Import/Export → *Import an iCalendar (.ics) or vCalendar file*, or in the new Outlook and on the web, **Add calendar → Upload from file**) or Google Calendar (Settings → **Import & export**). It's a copy, not a live link: save a new one when reminders change, removing the old events first if your calendar keeps copies. The names of your items and letters go into that calendar.

## Two PCs

**Import & backup → Two PCs → Choose shared folder…** keeps OpenSafe the same on two PCs (say a laptop and a desktop) through a folder both can see, such as one in OneDrive. Choose the same folder on each PC.

- **How it works:** the whole inventory is handed over rather than mixed. When you change something, OpenSafe copies this PC's inventory to the folder (about 15 seconds later, and when it closes). The other PC checks the folder when it starts and every 90 seconds while it's open, and takes the newer copy. Only changed photos and files are copied each time.
- **If both PCs were changed** before they caught up with each other, nothing is overwritten. OpenSafe asks which copy to keep (**Use the copy from …** or **Use this PC's copy**) and saves the other as a backup you can restore from **Restore from a backup…**.
- **The first time on the second PC:** if that PC has no items yet, it takes the copy straight away. If it already has its own, it asks first.
- **Encryption:** with password protection on, everything in the shared folder stays encrypted, and the second PC opens with the first PC's password (and the same vault PIN). It locks after taking a copy that came with a different password setup. Without password protection the folder copy isn't encrypted, so OpenSafe warns you before you start.
- **A copy still arriving:** OpenSafe checks every file against the list the other PC wrote, and waits if OneDrive hasn't finished copying, so a half-copied inventory is never taken.
- **Worth knowing:** settings (such as the automatic-backup folder) are shared too. The vault locks when a newer copy arrives. Use one PC at a time for the best results: changes made on both at once need the choice above. **Stop keeping in step** leaves both copies where they are.

## Password protection and the vault

**Settings → Password protection** encrypts everything OpenSafe stores: the item list, photos, documents and daily backups.

- **Encryption:** files are encrypted with AES-256-GCM using a random master key. The master key is stored only in wrapped form, encrypted with a key derived from your password (scrypt, N=2¹⁷).
- **Asking for the password:** OpenSafe asks for it every time it opens. **Lock OpenSafe** (bottom of the menu) locks it straight away. Five wrong passwords in a row add a 30-second wait, which doubles each time.
- **Recovery key:** when you turn protection on, you get a 24-character recovery key, shown once. It resets a forgotten password or vault PIN. **If you lose both the password and the recovery key, the data can't be recovered.**
- **Turning it off:** protection can be turned off, which decrypts everything again, or the password changed. A new recovery key can be made at any time, and the old one then stops working.

**The vault** is a second layer, opened with a separate 4–8 digit PIN:

- **What goes in:** move a whole item into the vault, or put single photos and documents in it, such as an ID scan or a V5C logbook.
- **Separate key:** vault items and files are encrypted with their own key, which is unlocked by the PIN or the recovery key.
- **While locked:** vault items are hidden and left out of totals, reminders, reports and CSV exports. Vault files show only as "Vault file".
- **Locking:** the vault locks when OpenSafe locks or closes, or with **Lock vault**.

Notes:
- Photos are decrypted in memory to show them. A document you open is decrypted into a private temporary folder, which is deleted when OpenSafe locks or closes.
- PDF reports and CSV exports are saved unencrypted, because they're meant for sharing.
- A full backup to a folder stays encrypted. Restoring an encrypted backup needs the password that was in use when the backup was made.
- Protection guards against someone reading your files, for example from a stolen laptop or a copied backup. It can't protect against malware running on your PC while OpenSafe is unlocked.

## Adding items from your phone or tablet: OpenSafe Capture

OpenSafe Capture is a small app for your phone or tablet that works offline. You add items with photos, details and receipts, then export them all as one `.opensafe` file to import on the PC. It needs no Wi-Fi link, firewall changes or account, and nothing leaves the device until you export.

1. On your phone, open **https://guestymark-spr.github.io/OpenSafe/** in Chrome, or scan the QR code on OpenSafe's **Import Files** screen. Tap **Install** (or ⋮ → **Add to Home screen**).
2. Add items with the round **+** in the middle of the bar along the bottom. They're saved on the device.
3. Go to **Send** (bottom right; a red number shows how many things are waiting) and tap **Send to PC**. Send the file with Quick Share, Bluetooth, email, Google Drive or OneDrive, or save it to Downloads and copy it over USB.
4. On the PC, click **Import from phone…**, double-click the `.opensafe` file, or drag it into the OpenSafe window.

The bar along the bottom has four sections and the **+** button:

- **Home:** good morning/evening, a tile for what's waiting to send and one for your inventory, **Coming up** (what's due in the next 30 days), quick buttons (scan a label, scan a letter, spending receipt, photograph an item), and everything on this phone (new items, scanned documents, spending receipts, changes from scanning labels).
- **Scan:** scan an item's label, stock check, scan a document, scan a room, spending receipt, log a service.
- **Items:** your inventory from the PC (read-only), with search, the grab list, packing lists and documents.
- **Send:** what's waiting, **Send to PC**, how it gets there, and **Send everything again**.

It uses the same colours and line icons as the PC app, and follows the phone's dark mode.

Importing the same file twice is safe. Items already imported are skipped, details you edited on the PC are kept, and only new photos or receipts are added.

### Updating items by scanning their labels

Tap **Scan → Scan an item's label** (or **Scan a label** on Home) (or scan the label with the phone's camera app). Choose what happened: moved, lent, back, needs repairing, gone for repair, repaired, sold, lost or stolen, got rid of, or a note. Changes wait on the phone (tap one to undo it) and go in the next **Send to PC**.

When you import the file on the PC:
- each change is applied once, in the order you made them, and added to the item's notes with the date, so the notes keep a history of moves and loans;
- a change is skipped, and listed in the import summary, if you edited that item on the PC after making the change on the phone;
- an export with changes needs OpenSafe 1.6 or later on the PC.

### Photos and receipts for items you already have

After scanning a label, **📷 Add photos** or **🧾 Add a receipt** (a photo or PDF) adds them to that item on the PC at the next import. They're added even if you've edited the item on the PC since, because adding a photo can't overwrite anything. This needs OpenSafe 1.8 or later on the PC.

### Stock check

Tap **📋 Stock check**, choose a place (for example Garage), and scan every label you can find. The camera stays on between labels. At the end you'll see:
- what's in the wrong place, with a button to record it as moved there;
- what wasn't found;
- what's lent out;
- what's where it should be;
- any labels that aren't in the inventory copy on the phone.

It uses the inventory copy on the phone plus any changes waiting to export, so load a recent inventory file first.

### Scan a document

Tap **Scan → Scan a document** and point the camera at a letter. A green outline shows when it finds the page; tap the round button. Then:
- drag the four corners if they're not quite on the page's corners;
- choose **Black & white** (clean, small files, best for letters) or **Colour**, and **⟳** to turn the page;
- **Use this page**, and the camera is ready for the next page.

The page is straightened and the lighting evened out (shadows, a dim corner) on the phone. Tap **Done**, add a title, type, who it's from, its date, a reference and a reply-by date if you like, and **Save document**. You can also add pages from photos you already have with **🖼 Choose photos** (handy for sharper pictures from the phone's own camera app).

Scanned documents go in your next **Send to PC** (they need OpenSafe 2.6 or later on the PC). On the PC each one becomes a single PDF in **Documents**, and the words on its pages are read so you can search them. Importing the same file twice doesn't add it twice.

Tips: the page is found most reliably on a darker surface, with the whole sheet in view and no fingers over the corners. Good, even light gives the clearest text.

### Scan a room

Tap **Scan → Scan a room**, say which room it is (for example *Home / Lounge*), and walk slowly round pointing the camera at your things. The phone recognises everyday items and boxes them on screen: TVs, laptops, keyboards, phones, sofas, chairs, tables, beds, fridges, ovens, microwaves, bikes, motorbikes, cars, suitcases and a few more. Tap **Finish** to see what it found, untick anything wrong, rename as you like, and save. Each one becomes a new item in that room with two photos (a close-up and the whole view), category filled in and the tag *room scan*, ready to export.

What it can't do:
- It knows 34 kinds of everyday thing. It won't recognise tools, jewellery, camping kit or most small things; add those yourself.
- It names the kind of thing ("Laptop"), not the brand or model.
- If there are several of the same thing, it counts the most it saw at once. Panning past three chairs one at a time may give one chair; check the list.

How it works: it uses Google's free [MediaPipe](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector) object detector (Apache-2.0, in `mobile/detector/`) with Google's EfficientDet-Lite0 model. The first scan needs the internet once to download about 19 MB: the engine from this app's site, and the model from Google, which is checked against its SHA-256 before use. After that it works offline. The camera picture is processed on the phone and never sent anywhere. MediaPipe also tries to send usage statistics to Google; Capture's security policy blocks that address, so nothing is sent.

### Adding items: vehicles, reading receipts and labels, and copying the last one

- **Vehicle or boat:** choose *Car, van or motorbike* or *Boat* in the item form for the same boxes as on the PC: registration, mileage, VIN, engine number, fuel, MOT, road tax and service dates and colour, or a boat's name, engine hours, hull ID, MMSI, call sign, mooring and service date. Choosing the category *Vehicles* (or *Marine*) picks it for you. If the item is already on the PC, only its empty boxes are filled.
- **Read the receipt:** after adding a photo of a receipt, **Read the receipt** fills in the shop, date and price paid, if those boxes are empty. **Read serial number from the last photo** does the same for a rating plate or label's serial and model numbers. The reading happens on the phone with [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0, in `mobile/ocr/`), the same reader as the PC. The first time it needs the internet to download about 7 MB from this app's site. After that it works offline, and the picture never leaves the phone. It can misread, so check what it fills in.
- **Same as last item:** when adding several things, the button at the top of a new item copies the category, place, brand, shop, date bought, condition and tags of the last item saved on this phone, into the boxes that are still empty.

### Logging a service

**Scan → Log a service**, then choose the vehicle or boat (or scan its label). For any other item, scan its label and choose **Log a service**. Enter what was done (Service, MOT, tyres, oil change and so on), the date, mileage or engine hours, cost, who did it, details and when the next one is due (**In 6 months**, **In a year** or **In 2 years** fill it in), and add a photo or PDF of the invoice. On the PC it's added to the item's service log with the invoice. A service is a new entry, so it's added even if you've edited the item on the PC since. The vehicle's mileage (or engine hours) is updated if the new reading is higher, and the next MOT, road tax or service date replaces an earlier one. Needs OpenSafe 2.31 or later on the PC.

### Spending receipts

**Spending receipt** (on Home or Scan): photograph a till receipt and it reads the shop, date and total. Choose the category (your Bills & budget categories, once you've loaded an inventory file from OpenSafe 2.31 or later) and **Card** or **Cash**, and **Save receipt**. It goes with your next **Send to PC**. See *Receipts from your phone* under Bills & budget for what happens on the PC.

### Coming up

With your inventory loaded, Home shows what's due in the next 30 days, and **See all** shows the next year. It covers warranties, MOT, road tax and services, insurance renewals, letters to reply to, complaints and things due back. It comes from the PC's reminders when you saved the inventory file, so save a new one now and then. Things you've changed on the phone since are taken into account: something marked as returned or sold drops off, and a service you log adds its next due date.

### Lock with fingerprint

**⋮ → Lock with fingerprint…** makes Capture ask for your fingerprint, face or screen lock (PIN, pattern or password) when it opens, and when you come back to it after a minute or more. While Capture is in the background, its screen is covered, so the app switcher doesn't show your things. It uses the phone's own screen lock through the browser (WebAuthn), so it needs Chrome on Android with a screen lock set up. It's a lock screen for the app, not extra encryption. The inventory copy is already encrypted with its passphrase, but new items, receipts and scans waiting to send are stored as they are. If the phone's screen lock is ever removed, Capture can't be unlocked until you clear its site data in Chrome, which also deletes anything not yet sent.

### Wish list, where I parked, and things not sent yet

- **Wish list** (Home → Quick): things you'd like to buy, with a rough price and where or a link, and the total. **Bought it** turns one into a new item with the name, price, shop and today's date filled in. Kept on the phone only.
- **Where I parked** (Home → Quick): saves where you are (with location allowed for the Capture site), a note such as "Level 3, bay 42", an optional photo and when the ticket ends (it counts down). **Walk back to it** opens Google Maps with walking directions. Kept on the phone only; **I've got back** clears it.
- **Can take it back until:** a new item can have the last day it can be returned (most things bought online can be cancelled within 14 days of delivery). The PC reminds you up to 14 days before.
- **Not sent yet:** if things have been waiting two days or more to go to the PC, Home says so with a **Send** button, because until they're sent they're only on the phone.

### Your inventory on the phone

On the PC, go to **Phone app → Send your inventory to the phone**, choose a passphrase (at least 6 characters) and click **Save inventory for phone…**. Send the `.opensafe-view` file to the phone the same way as an export, then in Capture open **My inventory**, load the file and enter the passphrase.

- **Encryption:** the file is encrypted with AES-256-GCM using a key from your passphrase (PBKDF2-SHA256, 310,000 rounds). You enter the passphrase once per file: after that the phone keeps the unlock key in the app's storage (as a non-extractable Web Crypto key; the passphrase itself isn't stored), so it opens straight away. **⋮ → Lock inventory** removes the key so it asks again. Anyone who can unlock your phone and open Capture can see the inventory, so keep a screen lock on the phone.
- **Read-only:** it's a copy with small photos and the main details. Make a new file whenever you want the phone up to date. Vault items are left out unless you tick **Include vault items** while the vault is open.
- **Bigger photos:** tick **Include bigger photos** before **Save inventory for phone…** to put every photo in (up to 8 an item, vault ones left out) at up to 1600 pixels. On the phone, an item then shows its photos with a count. Tap one for full size, where you can pinch to zoom on a serial number or damage. Each photo adds about 200 KB to the file, up to 150 MB of photos in all. If that's reached, the rest keep only their small photo, and the PC tells you how many were left out.
- **Labels:** **Scan label** (or the phone's camera app) opens the item a QR label belongs to.
- **Contacts and calls:** with contacts saved on the PC, **Contacts** in Items lists them with their numbers. Tap a number to phone them. When you come back to Capture, it offers **Log your call to …?** with the number and the time already in, and the length worked out from when you tapped the number. Change the length if the wait was longer or shorter. **Scan → Log a call** logs any call: I phoned them or they phoned me, who with, the case, the date and time, who you spoke to, their call reference, what was said, what they promised and a date for it. Calls go to the PC with **Send to PC** and arrive as phone calls in Documents, in their case. This needs OpenSafe 2.36 or later on the PC.
- **Sell it:** an item's page has **Sell it**, with an advert written on the PC from the item's brand, model, condition, when it was bought, mileage or MOT for vehicles, and service history. It's the same text as the PC's Sell button, and it never includes your notes, the serial number or the price paid. Edit the title (eBay allows 80 characters), add an asking price, then **Copy title**, **Copy description**, or **Share** the advert and the item's photos to Marketplace, eBay, WhatsApp and so on. Some apps take only the photos from a share, so paste the copied text there. **It's sold** records the date, price and buyer, like the Sold action.
- **Select:** tap **Select** in Items, tick items (or **All shown** after a search), then **Move to…** a place, such as a room, a shelf or a box. Each one becomes a move, sent with your next **Send to PC**, and items already there are skipped.
- **Tablets:** on a wide screen (840 pixels or more, such as the Galaxy Tab S7+ in landscape), the item opens beside the list instead of over it.
- **Share to OpenSafe:** with Capture installed on the home screen, a PDF, photo, email or other file can be shared to it from another app (Files, Gmail, a banking app…). Capture asks for a title and whether it's a document or Data, keeps it, and sends it with your next **Export to PC** as it is (needs OpenSafe 2.15 or later on the PC). The Share option may not appear straight away after Capture updates.
- **Sort, filter and totals:** under the search box, sort by name, value, place or type, and show one type or one place (a top-level place such as Home includes everything inside it). The line underneath says how many are shown and what they're worth.
- **Edit details:** **Move, lend or report a problem… → ✏️ Edit details** changes an item's name, make, model, type, serial number, prices, dates, shop, return date and mileage. Only what you change is sent; the PC applies it unless the item was changed on the PC after that (then the PC keeps its own, and says so when importing). Needs OpenSafe 2.43 or newer on the PC.
- **Share** on an item sends its details and photos to another app (WhatsApp, email, Messages). **🚨 It's been stolen** shows what to do (police on 101, or 999 if it's happening now; ask for a crime reference number; tell your insurer) and **Share the report**: name, make and model, serial number, registration, VIN or frame number, value, where it was kept, notes and photos. It can also mark the item lost or stolen.
- **Manuals:** tick **Include manuals** when saving the inventory for the phone (PC) to put items' files of the type Manual in, as pages to read offline, under 📄 Documents (the Manuals folder) and on the item.
- **Documents:** letters and files you marked **Keep a copy on my phone** on the PC are under **📄 Documents**, as page pictures (pinch to zoom), searchable by title, sender, reference and the words in them. An item's page lists the documents linked to it. Each page makes the file bigger; OpenSafe shows the file size when it saves it.

Camera scanning uses the browser's BarcodeDetector, which Chrome on Android supports. If a browser lacks it, type the number in. While the camera is on (scanning labels, stock checks, rooms and documents), a **torch** button at the top right turns the phone's light on and off. It only appears if the phone lets the browser use its torch.

The app is an installable web app (PWA) served from the `mobile/` folder through GitHub Pages. It stores items in the browser's IndexedDB on the device.

## Wi-Fi link (advanced)

![Phone link](docs/phone-link.png)

OpenSafe can also run a small web server on your home network, so a phone on the same Wi-Fi can add items straight to the PC. It's off until you switch it on under **Phone → Wi-Fi link**, and it needs the pairing code from the QR code. Some routers and phone browsers block this kind of connection. The Phone screen has a **Fix Windows Firewall** button and a connection log to help you sort it out.

## Install

Download `OpenSafe-Setup-x.y.z.exe` from [Releases](../../releases), or from the latest run under **Actions → Build Windows app → Artifacts**. The app isn't code-signed, so Windows SmartScreen may warn you: choose **More info → Run anyway**.

### Automatic updates

The installed version checks GitHub for a new release when it starts and every 4 hours. It downloads updates quietly in the background, then shows a **Restart now** bar. If you choose **Later**, the update installs the next time you close OpenSafe. Your items, photos and settings are kept. Check for updates yourself under **Settings → Updates**.

The portable exe and the zip can't update themselves, so use `OpenSafe-Setup` to get updates.

Your data is saved in `%APPDATA%\OpenSafe\data`. **Import & backup → Open** (next to the data folder path) opens it.

## Build it yourself

```bash
npm install
npm start          # run in development
npm test           # data and phone-link tests
npm run dist:win   # installer + portable exe (run on Windows)
```

Every push to `main` builds the Windows installer through GitHub Actions. If the `version` in `package.json` hasn't been released yet, the build is also published as a GitHub release (tag `v<version>`), and installed copies update themselves.

To release an update:

```bash
npm run release:patch   # 1.0.0 -> 1.0.1 (fixes)
npm run release:minor   # 1.0.1 -> 1.1.0 (new features)
```

Or just change `version` in `package.json` and push. The repo must be public for the app to see releases.

## Project layout

```
src/main.js         Electron main process: window, file dialogs, PDF/CSV export, IPC
src/preload.js      Safe bridge between the window and the main process
src/store.js        Data store (JSON file + attachments folder, daily backups, encryption, vault)
src/secure.js       Encryption primitives (AES-256-GCM, scrypt, recovery key, X25519)
src/phoneServer.js  Wi-Fi phone link (token-protected local web server)
src/report.js       Insurance/inventory PDF layout
src/doctext.js      Reads the words in PDFs, Office files, emails and pictures (for Documents and Data search)
src/phonedocs.js    Turns scanned documents from the phone into PDFs
src/viewer.js       Shows PDFs, emails, Word and Excel files inside OpenSafe
src/letterinfo.js   Suggests who a letter is from, its date and reference
src/sync.js         Keeps two PCs in step through a shared folder
src/letter.js       Letters you write (A4 page and Word file)
src/redact.js       Hides private details in Bundle PDFs
src/ics.js          Reminders as a calendar file
src/watcher.js      Watches a folder for new files
src/statement.js    Drafts a statement from a case
src/pdfform.js      Fills in PDF forms
src/complaints.js   Complaint stages and time limits
src/orderinfo.js    Reads order confirmation emails
src/summary.js      Monday summary wording
src/kinpack.js      "If something happens to me" locked file
src/bankcsv.js      Reads bank CSV exports
src/bankpdf.js      Reads bank statement PDFs, checked against the running balance
src/budget.js       Bills & budget sums
src/bundle.js       Bundle PDF: chosen documents in date order with a contents page and page numbers
src/renderer/       Desktop UI (plain HTML/CSS/JS)
src/phone/          Phone page for the Wi-Fi link
mobile/             OpenSafe Capture phone/tablet app (published to GitHub Pages)
test/               Unit tests and a screenshot smoke test
```

MIT licence.

OpenSafe uses [pdf.js](https://github.com/mozilla/pdf.js) (Mozilla, Apache-2.0) to read PDFs, [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) (MIT) to draw scanned PDF pages for reading, [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0) to read text in pictures, [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT) to make PDFs, [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause) to show Word files, and [@kenjiuno/msgreader](https://github.com/HiraokaHyperTools/msgreader) (Apache-2.0), [@kenjiuno/decompressrtf](https://github.com/HiraokaHyperTools/DeCompressRTF) (BSD-2-Clause), [rtf-stream-parser](https://github.com/mazira/rtf-stream-parser) (MIT) and [iconv-lite](https://github.com/ashtuchkin/iconv-lite) (MIT) to read Outlook .msg emails, and [JSZip](https://github.com/Stuk/jszip) (MIT) to write Word files.
