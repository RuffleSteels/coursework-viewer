# Coursework for schools

The homepage, upload form, viewer and editor run in the same Next.js app at /coursework. Follow README.md for deployment. The previous /coursework/private/index.html links redirect to the original viewer.

## Sharing

Anyone with access to the homepage can upload without signing in.

On the homepage, choose a PDF or PowerPoint file up to 100 MiB. For Google Slides, first download a PowerPoint copy. Select Encrypt and upload. Keep the original and save all three links.

- The viewing link allows reading and downloading the full file, including notes.
- The private editing link allows editing and gives access to the deletion token. Use Share in the viewer to copy a reader link. Do not copy the owner's address bar to share.
- The deletion link removes the hosted copy and saved changes. Anyone who has already downloaded it may keep a copy.

Open the editing link to manage bookmarks or edit a PowerPoint slide. Navigate to the slide, select Edit slide, apply changes in Properties and choose Save slide. Other readers see updates when they reload. PDF files use the same viewer with bookmarks and download. The original encrypted bytes are retained until deletion. Replaced images and hidden content may remain in a downloaded presentation. The editor is not a redaction tool.

## Privacy and deployment

The browser encrypts the file, name and updates with AES-GCM. A separate random key for each submission travels in the URL fragment. Private links can appear in browser history and must be handled like credentials. The server sees file sizes, timing, IP addresses and which slides have changed. It cannot recover lost keys from stored ciphertext. The app administrator controls the code delivered to browsers and could change it to capture keys. For stronger separation, the school should control deployment of the entire app. Have it independently reviewed before using real student data.

Original legacy presentations remain readable by the server. The Mac studio uses local PowerPoint for faithful static previews before encryption, including temporary unencrypted files on that Mac. Browser-only installations and edited slides use on-demand rendering and may differ in layout or font metrics. Embedded playback depends on browser codec support.
