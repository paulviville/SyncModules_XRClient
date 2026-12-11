import ClientSession from "./SyncModulesApp/ClientSession.js";
import XRStage from "./SyncModulesApp/XRStage.js";
import InputRouter from "./SyncModulesApp/InputRouter.js";
import MouseInput from "./SyncModulesApp/MouseInput.js";
import XRInput from "./SyncModulesApp/XRInput.js";
import EditorApp from "./EditorApp.js";

/**
 * XR client: XR stage, controllers and mouse input, editor app.
 * Server from the page URL ( ?url=ws://localhost&port=3000 ), the deployed one by default.
 */

const params = new URLSearchParams( window.location.search );

/// controllers buttons: 0 select, 1 grip, 3 joystick, 4 a/x, 5 b/y
const XR_BINDINGS = {
	actions: {
		select: { hand: "left", index: 0, event: "buttonUp" },
		aim: { hand: "left", index: 0, event: "buttonHeld" },
		spawn: { hand: "left", index: 1, event: "buttonDown" },
		delete: { hand: "left", index: 4, event: "buttonDown" },
		duplicate: { hand: "left", index: 5, event: "buttonDown" },
		cycleMode: { hand: "right", index: 1, event: "buttonUp" },
		colorMenuShow: { hand: "left", index: 3, event: "touchStart" },
		colorMenuHide: { hand: "left", index: 3, event: "touchEnd" },
		primitiveMenuShow: { hand: "right", index: 3, event: "touchStart" },
		primitiveMenuHide: { hand: "right", index: 3, event: "touchEnd" },
	},
	axes: { colorMenu: "left", primitiveMenu: "right" },
	pointers: { right: 0 },
};

/// page, outside of XR
const MOUSE_BINDINGS = {
	click: "select",
	keys: { n: "spawn", Delete: "delete", c: "duplicate", m: "cycleMode", p: "cyclePrimitive" },
};

const session = new ClientSession( );
const stage = new XRStage( document.body, session );
const input = new InputRouter( [
	new XRInput( stage.renderer.xr, XR_BINDINGS ),
	new MouseInput( stage.domElement, stage.camera, MOUSE_BINDINGS ),
], stage );

/// page camera, synced, removed when entering XR ( the avatar head replaces it )
const cameraModule = session.addModule( "CameraModule", true, true );
stage.setViewVisible( cameraModule, false );
stage.controls.setModule( cameraModule );

const app = new EditorApp( { session, stage, input, cameraModule } );
app.start( );
stage.start( );

/// Debug
window.session = session;
window.stage = stage;
window.app = app;

window.addEventListener( "beforeunload", ( ) => session.beforeUnload( ) );

session.connect( params.get( "url" ) ?? "wss://icos.univ-reims.fr", params.get( "port" ) ?? "443" );
