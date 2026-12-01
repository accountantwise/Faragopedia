# Faragopedia User Guide and Best Practices

Welcome to Faragopedia! This app is your AI-powered companion for organizing, exploring, and maintaining your knowledge base. Think of the app as having two distinct sides: your **Immutable Sources** (the raw files you upload) and your **Knowledge base** (the living, interlinked pages the AI builds for you). 

Here is how to get the most out of the system based on best practices.

---

## 1. The Core Workflow

### Step 1: Ingestion (Adding Knowledge)
* **What to do:** Drop your raw files (e.g., meeting notes, client PDF reports, event transcripts) into the system using the **Sources View**.
* **How it works:** Once uploaded, tell the AI to "ingest" the source. The AI reads the document, extracts the key facts, and creates or updates relevant pages in the knowledge base. 
* **Best Practice:** Ingest sources one at a time when precision matters. Read the AI's generated files and edit them for accuracy and specific use cases. 

### Step 2: Querying (Extracting Value)
* **What to do:** Use the search bar or standard chat interface to ask questions about your network, clients, or past projects.
* **How it works:** The AI consults the index and pages to synthesize a clear answer with direct citations.
* **Best Practice:** If the AI generates an excellent comparison, table, or analysis during a chat, **copy the response and file it either as a new section in a relevant page or as a new page altogether.** Your explorations should compound!

### Step 3: Linting (Maintaining Health)
The **Lint View** keeps the knowledge base tidy in two ways.

* **Run checks** (no AI, a few seconds): reads every page for broken links, pages nothing links to, page details that don't load or don't fit the section, likely duplicates, and companies whose last job date is out of date. Results are grouped by kind. Some have a fix button ("Fix the link", "Make plain text", "Set to 2024-05-01").
* **AI review** (in the background): reads related pages together, such as a company with its people and the callsheets they were on, and lists contradictions between them (a different job title for the same job, a different company). The first review reads the whole knowledge base. After that, **Review changes** only rereads pages that changed, so it is quick and cheap. You can leave the page while it runs, and pause or resume it. A full review shows its cost before it starts.
* **Fixing:** tick AI findings and choose **Prepare fixes**, or use a check's fix button. Nothing changes yet: you see every edit as before-and-after and untick any you don't want. Fixes are small edits (one field, one sentence, one link), never a rewritten page. A snapshot is saved before anything is written. **Dismiss** removes an AI finding that is wrong.
* **Best Practice:** Run the checks after each import, and **Review changes** weekly. If a change isn't what you wanted, restore the snapshot from the **Snapshots Panel**.

---

## 2. Navigating the Interface

* **Knowledge base view:** Your main hub. Browse through dynamically organized folders. Use the **search bar** and **tag chips** to quickly filter down to specific entities (e.g., find all entries tagged `#prospect` or `#apparel`).
* **Sources View:** Review the raw files you’ve uploaded. You can browse, read, and manage (archive/download) these files here. You can also manually trigger ingestion for any pending files.
* **Link View:** The whole knowledge base's crosslink structure in one map. Pages appear as pills grouped by entity type. **Hover** any page to light it up and draw curves to every page it links to (and every page that links back). **Click** a page to focus it and read its full contents in a side panel — wikilinks inside the panel are clickable, so you can browse page-to-page without leaving the map. The **search bar** filters the map to pages whose content matches. Press **Esc** or click the background to reset.
* **Lint View:** Your knowledge base's health: code checks, the AI review and fixes you approve one by one (see Step 3).
* **Unread pages:** pages added or changed by an import or a fix show a blue dot. **Unread** above the page list shows them all, newest first, labelled New or Updated.
* **Archive:** archiving a page shows which pages link to it. **Unlink** (recommended) turns those links into plain text, so the sentences stay and nothing points at a missing page. Restoring the page from the Archive view can put the links back.

---

## 3. Top Best Practices for Success

**1. Treat your Sources as Sacred:** 
Never try to edit your raw source documents directly to fix a knowledge base error. Sources are immutable. If something is wrong in the knowledge base, update that page directly and consider curating your sources more closely before ingesting them.

**2. Leverage Bulk Actions for Organization:**
If a strategy shifts or you need to reorganize, use the **Bulk Move** feature to quickly reorganize folders or entities. The system will automatically rewrite all the internal links (`[[WikiLinks]]`) so nothing breaks.

**3. Lean on Tags:**
The AI will suggest tags, but you can manage them directly across the Knowledge base view. Use tags consistently to make cross-referencing easier (for example, applying `#q3-focus` to specific brands).

**4. The AI is Your Co-Pilot, Not an Autopilot:**
The AI handles the tedious bookkeeping—updating lists, maintaining links, reading old files to check for contradictions. **Your job is to steer.** Ask good questions, provide rich source material, and curate the focus of the app based on your goals.

**5. Backups Are Built-In:**
Every lint fix and bulk change saves a snapshot first. If a change isn’t what you wanted, you can restore it from the Snapshots Panel with one click. The live knowledge base is also backed up every night.
