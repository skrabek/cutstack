<div align="center">

<img src="../redesign/site/icon.svg" width="88" height="88" alt="">

# CutStack

List the wood you have and the parts you need. CutStack works out what to buy and how to cut it.

**[Try it live](https://projects.skrabek.com/cutstack/)** · [More projects](https://projects.skrabek.com/) · Made by [Skrabek](https://skrabek.com/)

<a href="https://projects.skrabek.com/cutstack/"><img src="readme/cutstack-cut.gif" alt="Twelve loose garden bed parts slide onto seven boards, a saw makes each cut, and the leftovers are measured"></a>

</div>

It runs in the browser, saves your projects there, and works offline.

- **Boards:** lumber by the length, with the blade’s width counted in every cut.
- **Sheets:** plywood and panels, with grain direction, edge trim and numbered steps.
- **Wall framing:** plates and studs worked out from the wall’s size, ready to add to the parts list.
- **Paper for the shop:** a cut sheet on Letter or A4, in colour or black and white.

<details>
<summary><b>See the app: change a part, and it says at once if it still fits</b></summary>
<br>

<img src="readme/cutstack-edit.gif" alt="Asking for eight long boards instead of four; CutStack says four parts no longer fit and why">

</details>

## Run it

Needs only [Node](https://nodejs.org).

```
node redesign/server.js
```

Then open http://127.0.0.1:4190/cutstack/

The whole app is in [`redesign/site`](../redesign/site): plain HTML, CSS and JavaScript, with no build step. The [notes](../redesign/README.md) say how it fits together, and the [feature list](../redesign/FEATURES.md) shows what it does.

## Built with

[GitHub’s Primer](https://primer.style) colours, sizes and icons, copied in with their licences. CutStack is not made or endorsed by GitHub.

It is a planning tool. Check every measurement, your blade width and your setup before you cut.
