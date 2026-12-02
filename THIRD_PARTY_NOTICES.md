# Third-party and historical references

This is an independent, unofficial reconstruction. OpenAI and ChatGPT names and visual references belong to their respective owners. No affiliation, subscription entitlement or historical model availability is implied.

Historical open-source references are pinned in `references/sources.json`:

- Chatbot UI, Mckay Wrigley, MIT License, copyright 2023. The historical frontend is the main interaction and layout reference; its archive retains the original license.
- gpt-code-ui, Rick Lamers. Original LICENSE retained in its archive; used as an architecture reference, not as a production Python executor.
- LibreChat / ChatGPT Clone. Original LICENSE.md retained in its archive; used as a secondary layout reference.
- ChatGPT Source Watch, 0xdevalias: content CC BY 4.0 and supporting code MIT, with explicit exceptions for `orig/` and `unpacked/`. Those files retain their original creators' copyright. **They are research-only, excluded from Git, Docker context, application builds and source delivery archives.** No official bundle code is copied into the app.

Historical screenshots are attributed with their original discussion links and dates in the source manifest. They are local research evidence and are not used as application assets. The delivery comparison uses our own browser captures of the open-source baseline and the independent app, not republished official JavaScript.

The application uses a system font stack rather than redistributing proprietary Söhne font files. The assistant avatars in `app/assets/avatars/` (OpenAI logo on the GPT-3.5 green / GPT-4 purple background, and the Code Interpreter terminal mark) were supplied by the project owner to match the 2023 interface. They are trademarks or artwork of OpenAI, are **not** covered by this project's MIT License, and should be replaced before any public redistribution. Current package licenses remain in their installed npm packages and are recorded by the exact versions in package-lock.json.

See [LICENSE](LICENSE) for the MIT License, [NOTICE](NOTICE) for what it does not cover, and [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) for every referenced project and dependency.

The Code Interpreter historical prompt excerpt was supplied by the user from SkalskiP/awesome-chatgpt-code-interpreter-experiments, README section “Accessing Code Interpreter System Prompt.” Only that excerpt is included, with attribution and source hashes in prompts/manifest.json. Its community-reported origin is distinguished from independently authenticated official material; the rest of that repository is not bundled or executed.
