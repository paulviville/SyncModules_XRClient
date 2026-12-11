import ClientSession from "./SyncModulesApp/ClientSession.js";
import XRStage from "./SyncModulesApp/XRStage.js";
import InputRouter from "./SyncModulesApp/InputRouter.js";
import MouseInput from "./SyncModulesApp/MouseInput.js";
import XRInput from "./SyncModulesApp/XRInput.js";
import EditorApp from "./EditorApp.js";
import GUIController from "./GUIController.js";
import { VRButton } from "./three/webxr/VRButton.js";

/**
 * XR client: XR stage, controllers and mouse input, editor app, and a sidebar outside of XR.
 * The server and instance are chosen in the sidebar. A server in the page URL
 * ( ?url=ws://localhost&port=3000 ) is connected to at once.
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

const viewport = document.getElementById( "viewport" );

const session = new ClientSession( );
const stage = new XRStage( viewport, session, { button: false } );
viewport.appendChild( VRButton.createButton( stage.renderer ) ); /// centered on the viewport, not under the sidebar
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

const serverUrl = params.get( "url" ) ?? undefined;
const serverPort = params.get( "port" ) ?? undefined;

const guiController = new GUIController( { url: serverUrl, port: serverPort } );
guiController.modulesRegistry = session.modulesRegistry;
guiController.setNetworkCallbacks(
	( url, port ) => session.connect( url, port ),
	( ) => session.disconnect( ),
);
guiController.setInstanceCallbacks( {
	join: ( instanceUUID ) => session.joinInstance( instanceUUID ),
	leave: ( ) => session.leaveInstance( ),
	add: ( ) => session.addInstance( ),
	remove: ( instanceUUID ) => session.removeInstance( instanceUUID ),
	clear: ( instanceUUID ) => session.clearInstance( instanceUUID ),
} );
session.setInstanceCallbacks( {
	onInstancesList: ( instancesList ) => guiController.setInstancesList( instancesList ),
	onInstanceChange: ( instanceUUID ) => guiController.setCurrentInstance( instanceUUID ),
} );
stage.addEventListener( "sessionstart", ( ) => guiController.setModulesShown( false ) );
stage.addEventListener( "sessionend", ( ) => guiController.setModulesShown( true ) );

/// toolbar, the canvas follows the viewport size
const page = document.getElementById( "app" );
const fullscreenButton = document.getElementById( "btn-fullscreen" );

document.getElementById( "btn-sidebar" ).onclick = ( ) => page.classList.toggle( "sidebar-hidden" );
fullscreenButton.onclick = ( ) => {
	if ( document.fullscreenElement ) {
		document.exitFullscreen( );
	} else {
		page.requestFullscreen( ).catch( error => console.warn( error ) );
	}
};
document.addEventListener( "fullscreenchange", ( ) => {
	fullscreenButton.textContent = document.fullscreenElement ? "✕" : "⛶";
} );

/// Debug
window.session = session;
window.stage = stage;
window.app = app;

window.addEventListener( "beforeunload", ( ) => session.beforeUnload( ) );

if ( serverUrl !== undefined ) {
	session.connect( serverUrl, serverPort ?? "443" );
}
