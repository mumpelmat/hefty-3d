---
title: "Shadows"
description: "Let the sun light your model: choose the date, the time, and the place, and see where the shadows fall."
order: 14.6
---

**View ▸ Shadows** lights the model with the sun, as it stands on a day, at a time, and in a place you choose. The sun button in the display bar does the same, and so does **Show shadows** in the **Shadows** section of the tray (**View ▸ Shadows Panel**). They start off, and while they are off they slow nothing down.

## The day and the time

Type a date, or drag **Day of the year** and **Time** and watch the shadows move. **Time** runs from sunrise to sunset, and the line below names both. Times are those of a clock in the place you chose, with daylight saving time where the place has it.

If the sun is below the horizon, everything lies in shadow, and the section says so.

## The place and north

**Place** offers cities around the world and starts with Mainz. For anywhere else, choose **Your own coordinates** and enter the latitude, the longitude, the hours from UTC, and whether daylight saving time is on.

Hefty works out the sun itself. It never asks where your computer is and needs no internet connection. The place you choose is saved in the file once the model has used shadows, so whoever gets the file can read it.

**North** turns the compass. At 0° north runs along the green axis. The number is the angle to the right of it, seen from above.

## How they look

- **On faces** and **On the ground** decide where shadows show. The ground lies at the height of the origin.
- **Soft edges** blurs the edge of a shadow a little.
- **Sunlight** is how bright the sun is, and **Light in shadow** how bright everything is that it doesn't reach.

Glass and other materials you can see through well cast no shadow. A component that [always faces the camera](/learn/groups-and-components/) casts its shadow as if it stood facing the sun, so the shadow doesn't change as you look around. A [section plane](/learn/viewing/#looking-inside-with-a-section-plane) lets the sun into the open model. Wireframe has no shadows. On a dark background the ground is lit around the model, so the shadows show.

## Scenes, prints, and files

Each [Scene](/learn/scenes/) remembers the shadows with its display settings, so one model can show the morning in one Scene and the evening in another. Changing shadows is no undo step.

A print in the [As shown](/learn/printing/#line-art-vs-as-shown) style and an exported image show the shadows. Line art doesn't, and neither do the web viewer and the phone.

SketchUp files bring their shadow settings along, those of their scenes too, and a save as `.skp` writes them back.
