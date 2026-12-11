# RadialMenu

Radial menu floating above a controller: a ring divided in quadrants, one per option, each holding a small 3D object.

- **touch** the joystick: the menu shows, nothing is highlighted;
- **push** it: the quadrant in that direction is highlighted, an arrow points to it;
- **release** it: the menu hides, the highlighted option is selected.

The joystick going back to its center keeps the last quadrant: only another direction changes it. Touching without pushing selects nothing. The menu is local, the other peers do not see it.

## Files
- `RadialMenu.js`: the menu, a three.js `Group`. Knows nothing of the controllers.
- `RadialMenuController.js`: attaches a menu to a controller and its joystick, through the `InputRouter`.

## Usage
```js
import RadialMenu from "./RadialMenu/RadialMenu.js";
import RadialMenuController from "./RadialMenu/RadialMenuController.js";

const menu = new RadialMenu( [
	{ value: "a", object: new Mesh( … ) }, /// forward
	{ value: "b", object: new Mesh( … ) }, /// then clockwise
	{ value: "c" }, /// the object is optional
] );

menu.addEventListener( "change", ( { index, option } ) => console.log( index, option.value ) );

const controller = new RadialMenuController( menu, stage, input, {
	show: "toolMenuShow",
	hide: "toolMenuHide",
	axis: "toolMenu",
	hand: "left",
} );

controller.dispose( ); /// removes the menu
```

The names are bound to a joystick ( button 3 ) in `XR_BINDINGS`, `main.js`:

```js
actions: {
	toolMenuShow: { hand: "left", index: 3, event: "touchStart" },
	toolMenuHide: { hand: "left", index: 3, event: "touchEnd" },
},
axes: { toolMenu: "left" },
```

The objects are centered and scaled to fit their quadrant: any size works. They belong to the caller, `dispose` leaves their geometries and materials.

## Events
Each event holds `index` and `option`, the highlighted quadrant ( `-1` and `undefined` when none ).

| Event | When |
| --- | --- |
| `show` | the joystick is touched |
| `change` | another quadrant is highlighted |
| `select` | the joystick is released with a quadrant highlighted, just before `hide` |
| `hide` | the joystick is released, or the XR session ends ( then without `select` ) |

Use `change` to apply an option live, `select` to apply it once.

## Settings
Second parameter of `RadialMenu`, all optional.

| Setting | Default | |
| --- | --- | --- |
| `innerRadius`, `outerRadius` | 0.05, 0.09 | ring, m |
| `border` | 0.0035 | width of the highlight frame, m |
| `objectScale` | 0.65 | size of the objects, relative to the quadrant |
| `deadZone` | 0.5 | joystick distance ( 0 to 1 ) under which the quadrant does not change |
| `hysteresis` | 0.15 | angle past an edge before leaving a quadrant, relative to the quadrant: no flickering between two |
| `color`, `highlightColor`, `arrowColor` | blue, black, red | |

The place above the joystick is `PLACES` in `RadialMenuController.js`, measured on the PICO 4 Ultra controllers.

## In this client
Built in `EditorMenus.js`, used by `EditorApp.js`:
- left joystick: 16 colors ( 12 hues, white, 2 grays, black );
- right joystick: primitive types.

Both apply on `change` to the selected primitive, and to the next ones created.
