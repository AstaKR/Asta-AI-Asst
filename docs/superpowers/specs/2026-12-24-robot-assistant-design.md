# Robot assistant and living Translate screen (mobile)

Agreed with the owner on 2026-12-24.

## What and why
The assistant should do things, not chat. A small 3D cartoon robot sits on the app's screens, moves, guides, listens
and carries out the request. The Translate screen shows two 3D cartoon people talking, instead of plain text boxes.

## Decisions by the owner
- 3D cartoon style, animated. Not photo-realistic, not a chatbot.
- "Call Anandhi" must work by voice. A setting, **Call without asking**, decides what happens:
  - **On**: the call is placed straight away.
  - **Off**: Dial opens with the person and languages filled in; the user presses Call.
- Languages must be right.

## Rules (builder's calls)
- *Call without asking* starts **off**; it is saved on the account.
- Even when it is on, nothing is dialled if the name matches nobody, matches more than one person, or a language was
  mentioned without saying whose it is. The robot asks or opens Dial instead. A wrong call cannot be taken back.
- Languages: the contact's saved pair, else the user's saved pair. Only an explicit "I will speak / I want to hear"
  changes them. The other person's languages are theirs to choose on their own phone.
- The contact list is never sent to the AI. The AI returns the name it heard; our server matches it.
- The robot is hidden during calls, face to face, live meetings and sign-in, and can be switched off.

## Approaches
1. **three.js inside a WebView, characters built in code (chosen).** Can be run and checked in a browser, WebView is in
   Expo's supported set, no model files or licences, works offline. Cost: one WebView while a scene is visible.
2. react-native-filament with GLB models: faster renderer, but support for our React Native version is unproven.
3. Rive or video loops: light, but 2D or unable to react to speech.

## Performance
One scene at a time, 30 fps cap, pixel ratio at most 2, paused when hidden or in the background, still pose when the
phone asks for reduced motion, a flat drawing when WebGL is missing. Mouths move while a voice plays; they do not follow
the exact sounds, because the voice service returns audio without timings.
