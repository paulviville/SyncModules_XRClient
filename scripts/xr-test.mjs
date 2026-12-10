/**
 * WebXR smoke test on the headset, driven over adb and the Chrome DevTools Protocol.
 *
 * Opens the client in the headset browser, records console output and exceptions,
 * clicks the VR button, checks an immersive session starts and renders frames,
 * then writes a report and screenshots to test-results/<timestamp>/.
 *
 * Prerequisites:
 * - the headset is connected wirelessly ( scripts/adb-connect.ps1 )
 * - the client is served locally ( npx serve . )
 *
 * Usage:
 *   node scripts/xr-test.mjs [--url http://localhost:3000/] [--ip 192.168.137.246] [--adb-port 5555]
 *                            [--cdp-port 9333] [--vr-seconds 5] [--no-vr] [--out test-results]
 *
 * Exit code: 0 if no exception was thrown and ( unless --no-vr ) the session rendered frames, 1 otherwise.
 *
 * No dependencies: uses Node's built-in fetch and WebSocket ( Node >= 22 ).
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BROWSER_PACKAGE = "com.pico.browser.overseas";
const BROWSER_ACTIVITY = "com.google.android.apps.chrome.Main";

/**
 * Hook injected in the page before any of its scripts:
 * wraps navigator.xr.requestSession to record the session lifecycle in window.__xrTest.
 */
const XR_HOOK = `( ( ) => {
	const state = window.__xrTest = { events: [ ], session: null, frames: 0, inputSources: [ ] };
	const log = ( type, data = { } ) => state.events.push( { type, time: performance.now( ), ...data } );
	if ( !navigator.xr ) { log( "noxr" ); return; }

	const requestSession = navigator.xr.requestSession.bind( navigator.xr );
	navigator.xr.requestSession = async ( mode, init ) => {
		log( "request", { mode, init: JSON.parse( JSON.stringify( init ?? { } ) ) } );
		try {
			const session = await requestSession( mode, init );
			state.session = session;
			log( "start", {
				enabledFeatures: session.enabledFeatures ? [ ...session.enabledFeatures ] : null,
				environmentBlendMode: session.environmentBlendMode,
				visibilityState: session.visibilityState,
			} );

			const requestAnimationFrame = session.requestAnimationFrame.bind( session );
			session.requestAnimationFrame = ( callback ) => requestAnimationFrame( ( time, frame ) => {
				state.frames++;
				callback( time, frame );
			} );

			const readInputSources = ( ) => {
				state.inputSources = [ ...session.inputSources ].map( source => ( {
					handedness: source.handedness,
					targetRayMode: source.targetRayMode,
					profiles: [ ...source.profiles ],
					hasGamepad: !!source.gamepad,
					hasHand: !!source.hand,
				} ) );
			};
			session.addEventListener( "inputsourceschange", readInputSources );
			session.addEventListener( "visibilitychange", ( ) => log( "visibility", { visibilityState: session.visibilityState } ) );
			session.addEventListener( "end", ( ) => log( "end", { frames: state.frames } ) );
			readInputSources( );
			return session;
		}
		catch ( error ) {
			log( "error", { name: error.name, message: error.message } );
			throw error;
		}
	};
} )( );`;

/**
 * Parses --key value / --flag command line arguments.
 * @param {string[]} argv
 * @returns {Object<string, string | boolean>}
 */
function parseArgs ( argv ) {
	const args = { };
	for ( let i = 0; i < argv.length; i++ ) {
		if ( !argv[ i ].startsWith( "--" ) ) continue;
		const key = argv[ i ].slice( 2 );
		const next = argv[ i + 1 ];
		if ( next === undefined || next.startsWith( "--" ) ) args[ key ] = true;
		else { args[ key ] = next; i++; }
	}
	return args;
}

/** @param {number} ms */
const sleep = ( ms ) => new Promise( resolve => setTimeout( resolve, ms ) );

/**
 * Headset reached through adb by its wireless serial ( ip:port ).
 */
class AdbDevice {
	#serial;

	/** @param {string} serial */
	constructor ( serial ) {
		this.#serial = serial;
	}

	get serial ( ) { return this.#serial; }

	/**
	 * Runs an adb command on this device.
	 * @param {string[]} args
	 * @param {boolean} [binary] returns a Buffer instead of a string
	 * @returns {string | Buffer}
	 */
	run ( args, binary = false ) {
		return execFileSync( "adb", [ "-s", this.#serial, ...args ], {
			encoding: binary ? "buffer" : "utf8",
			maxBuffer: 64 * 1024 * 1024,
			stdio: [ "ignore", "pipe", "pipe" ],
		} );
	}

	/** @returns {boolean} the device is listed by adb in the "device" state */
	isConnected ( ) {
		const output = execFileSync( "adb", [ "devices" ], { encoding: "utf8" } );
		return output.split( /\r?\n/ ).some( line => {
			const [ serial, state ] = line.trim( ).split( /\s+/ );
			return serial === this.#serial && state === "device";
		} );
	}

	/** @param {number} port reverses a local port so the headset reaches it on its own localhost */
	reverse ( port ) {
		this.run( [ "reverse", `tcp:${ port }`, `tcp:${ port }` ] );
	}

	/**
	 * Finds the browser's DevTools socket: its name ends with the browser pid, so it changes on restart.
	 * @returns {string | null}
	 */
	findDevToolsSocket ( ) {
		const match = this.run( [ "shell", "cat /proc/net/unix" ] ).match( /@(\S*devtools_remote\S*)/ );
		return match ? match[ 1 ] : null;
	}

	/**
	 * @param {number} localPort
	 * @param {string} socket
	 */
	forward ( localPort, socket ) {
		this.run( [ "forward", `tcp:${ localPort }`, `localabstract:${ socket }` ] );
	}

	/** @param {string} url opens the url in the headset browser */
	openUrl ( url ) {
		this.run( [ "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url, "-n", `${ BROWSER_PACKAGE }/${ BROWSER_ACTIVITY }` ] );
	}

	/** @returns {Buffer} png of what the headset displays */
	screencap ( ) {
		return this.run( [ "exec-out", "screencap", "-p" ], true );
	}
}

/**
 * Minimal Chrome DevTools Protocol client over one page target's WebSocket.
 */
class CDPClient {
	#socket;
	#nextId = 0;
	#pending = new Map( );
	#listeners = new Map( );

	/**
	 * @param {string} webSocketUrl
	 * @returns {Promise<CDPClient>}
	 */
	static async connect ( webSocketUrl ) {
		const client = new CDPClient( );
		client.#socket = new WebSocket( webSocketUrl );
		client.#socket.onmessage = ( event ) => client.#handleMessage( JSON.parse( event.data ) );
		await new Promise( ( resolve, reject ) => {
			client.#socket.onopen = resolve;
			client.#socket.onerror = ( ) => reject( new Error( `CDP connection failed: ${ webSocketUrl }` ) );
		} );
		return client;
	}

	/**
	 * Sends a command, resolves with its result, rejects with its error.
	 * @param {string} method
	 * @param {Object} [params]
	 * @returns {Promise<Object>}
	 */
	send ( method, params = { } ) {
		const id = ++this.#nextId;
		this.#socket.send( JSON.stringify( { id, method, params } ) );
		return new Promise( ( resolve, reject ) => this.#pending.set( id, { resolve, reject, method } ) );
	}

	/**
	 * @param {string} method event name, e.g. Runtime.consoleAPICalled
	 * @param {( params: Object ) => void} callback
	 */
	on ( method, callback ) {
		if ( !this.#listeners.has( method ) ) this.#listeners.set( method, [ ] );
		this.#listeners.get( method ).push( callback );
	}

	/**
	 * Evaluates an expression in the page, awaiting promises.
	 * @param {string} expression
	 * @returns {Promise<any>} the value, returned by value
	 */
	async evaluate ( expression ) {
		const { result, exceptionDetails } = await this.send( "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true } );
		if ( exceptionDetails ) throw new Error( exceptionDetails.exception?.description ?? exceptionDetails.text );
		return result.value;
	}

	close ( ) {
		this.#socket.close( );
	}

	#handleMessage ( message ) {
		if ( message.id !== undefined ) {
			const pending = this.#pending.get( message.id );
			if ( !pending ) return;
			this.#pending.delete( message.id );
			if ( message.error ) pending.reject( new Error( `${ pending.method }: ${ message.error.message }` ) );
			else pending.resolve( message.result );
			return;
		}
		for ( const callback of this.#listeners.get( message.method ) ?? [ ] ) callback( message.params );
	}
}

/**
 * One test run: open the page, record its console, enter VR, report.
 */
class XRTest {
	#options;
	#device;
	#cdp;
	#console = [ ];
	#exceptions = [ ];
	#report = { };

	/**
	 * @param {Object} options
	 * @param {string} options.url
	 * @param {string} options.serial
	 * @param {number} options.cdpPort
	 * @param {number} options.vrSeconds
	 * @param {boolean} options.vr
	 * @param {string} options.outDir
	 */
	constructor ( options ) {
		this.#options = options;
		this.#device = new AdbDevice( options.serial );
	}

	/** @returns {Promise<boolean>} passed */
	async run ( ) {
		const { url, outDir } = this.#options;
		mkdirSync( outDir, { recursive: true } );
		this.#report = { url, device: this.#device.serial, startedAt: new Date( ).toISOString( ), steps: [ ] };

		try {
			await this.#setup( );
			await this.#openPage( );
			await this.#readPage( );
			if ( this.#options.vr ) await this.#enterVR( );
		}
		catch ( error ) {
			this.#step( "failure", { error: error.message } );
			this.#report.error = error.message;
		}
		finally {
			this.#cdp?.close( );
		}

		this.#report.console = this.#console;
		this.#report.exceptions = this.#exceptions;
		this.#report.passed = !this.#report.error
			&& this.#exceptions.length === 0
			&& ( !this.#options.vr || ( this.#report.xr?.frames ?? 0 ) > 0 );
		writeFileSync( join( outDir, "report.json" ), JSON.stringify( this.#report, null, "\t" ) );
		this.#printSummary( );
		return this.#report.passed;
	}

	/** Checks the device and server, reverses the page port, forwards the DevTools socket. */
	async #setup ( ) {
		const { url, cdpPort } = this.#options;

		if ( !this.#device.isConnected( ) )
			throw new Error( `${ this.#device.serial } is not connected: run scripts/adb-connect.ps1 first` );

		const pageUrl = new URL( url );
		if ( [ "localhost", "127.0.0.1" ].includes( pageUrl.hostname ) ) {
			try { await fetch( url ); }
			catch { throw new Error( `${ url } is not served: run npx serve . first` ); }
			this.#device.reverse( Number( pageUrl.port || 80 ) );
		}

		let socket = this.#device.findDevToolsSocket( );
		if ( !socket ) {
			/// browser not running: start it, its socket appears shortly after
			this.#device.openUrl( url );
			for ( let i = 0; i < 20 && !socket; i++ ) {
				await sleep( 500 );
				socket = this.#device.findDevToolsSocket( );
			}
			if ( !socket ) throw new Error( "browser DevTools socket not found" );
		}
		this.#device.forward( cdpPort, socket );
		this.#step( "setup", { devToolsSocket: socket, cdpPort } );
	}

	/** Reuses a tab on the same origin or opens one, installs the XR hook, then loads the url. */
	async #openPage ( ) {
		const { url, cdpPort } = this.#options;
		const origin = new URL( url ).origin;
		const listTargets = async ( ) => ( await ( await fetch( `http://localhost:${ cdpPort }/json/list` ) ).json( ) )
			.filter( target => target.type === "page" && target.url.startsWith( origin ) );

		let targets = await listTargets( );
		if ( targets.length === 0 ) {
			this.#device.openUrl( url );
			for ( let i = 0; i < 20 && targets.length === 0; i++ ) {
				await sleep( 500 );
				targets = await listTargets( );
			}
			if ( targets.length === 0 ) throw new Error( `no tab on ${ origin } after opening it` );
		}

		this.#cdp = await CDPClient.connect( targets[ 0 ].webSocketDebuggerUrl );
		this.#cdp.on( "Runtime.consoleAPICalled", ( params ) => this.#console.push( {
			type: params.type,
			text: params.args.map( arg => arg.value ?? arg.description ?? arg.type ).join( " " ),
		} ) );
		this.#cdp.on( "Runtime.exceptionThrown", ( { exceptionDetails } ) => this.#exceptions.push( {
			text: exceptionDetails.exception?.description ?? exceptionDetails.text,
			url: exceptionDetails.url,
			line: exceptionDetails.lineNumber,
		} ) );
		this.#cdp.on( "Log.entryAdded", ( { entry } ) => this.#console.push( { type: `log:${ entry.level }`, text: entry.text, url: entry.url } ) );

		await this.#cdp.send( "Runtime.enable" );
		await this.#cdp.send( "Log.enable" );
		await this.#cdp.send( "Page.enable" );
		await this.#cdp.send( "Page.addScriptToEvaluateOnNewDocument", { source: XR_HOOK } );
		await this.#cdp.send( "Page.bringToFront" );

		const loaded = new Promise( resolve => this.#cdp.on( "Page.loadEventFired", resolve ) );
		await this.#cdp.send( "Page.navigate", { url } );
		await Promise.race( [ loaded, sleep( 15000 ) ] );
		/// let modules, glb files and the network connection settle
		await sleep( 3000 );
		this.#step( "open", { tab: targets[ 0 ].id } );
	}

	/** Records WebXR support and the page's state, screenshots the page. */
	async #readPage ( ) {
		this.#report.page = await this.#cdp.evaluate( `( async ( ) => ( {
			title: document.title,
			readyState: document.readyState,
			secureContext: isSecureContext,
			xr: !!navigator.xr,
			immersiveVR: navigator.xr ? await navigator.xr.isSessionSupported( "immersive-vr" ) : null,
			immersiveAR: navigator.xr ? await navigator.xr.isSessionSupported( "immersive-ar" ) : null,
			hooked: !!window.__xrTest,
			canvases: document.querySelectorAll( "canvas" ).length,
			buttons: [ ...document.querySelectorAll( "button" ) ].map( button => button.textContent.trim( ) ),
			viewport: [ innerWidth, innerHeight ],
			userAgent: navigator.userAgent,
		} ) )( )` );

		const { data } = await this.#cdp.send( "Page.captureScreenshot", { format: "png" } );
		writeFileSync( join( this.#options.outDir, "page.png" ), Buffer.from( data, "base64" ) );
		this.#step( "read" );
	}

	/** Clicks the VR button with a trusted input event, waits, records the session, then ends it. */
	async #enterVR ( ) {
		const rect = await this.#cdp.evaluate( `( ( ) => {
			const button = document.getElementById( "VRButton" )
				?? [ ...document.querySelectorAll( "button" ) ].find( button => /enter vr/i.test( button.textContent ) );
			if ( !button ) return null;
			const { x, y, width, height } = button.getBoundingClientRect( );
			return { x: x + width / 2, y: y + height / 2, text: button.textContent.trim( ) };
		} )( )` );
		if ( !rect ) throw new Error( "VR button not found" );
		if ( !/enter/i.test( rect.text ) ) throw new Error( `VR button is not enterable: "${ rect.text }"` );

		for ( const type of [ "mouseMoved", "mousePressed", "mouseReleased" ] )
			await this.#cdp.send( "Input.dispatchMouseEvent", { type, x: rect.x, y: rect.y, button: "left", clickCount: 1 } );
		this.#step( "click", { button: rect.text } );

		await sleep( this.#options.vrSeconds * 1000 );
		writeFileSync( join( this.#options.outDir, "headset.png" ), this.#device.screencap( ) );

		this.#report.xr = await this.#cdp.evaluate( `( ( ) => {
			const state = window.__xrTest;
			if ( !state ) return null;
			return {
				events: state.events,
				frames: state.frames,
				inputSources: state.inputSources,
				active: !!state.session && !state.events.some( event => event.type === "end" ),
			};
		} )( )` );

		await this.#cdp.evaluate( `window.__xrTest?.session?.end( ).catch( ( ) => { } )` );
		await sleep( 1000 );
		this.#step( "vr", { frames: this.#report.xr?.frames ?? 0 } );
	}

	/**
	 * @param {string} name
	 * @param {Object} [data]
	 */
	#step ( name, data = { } ) {
		this.#report.steps.push( { name, time: new Date( ).toISOString( ), ...data } );
	}

	#printSummary ( ) {
		const { page, xr, error } = this.#report;
		const lines = [ `${ this.#report.passed ? "PASS" : "FAIL" }  ${ this.#report.url }  ( ${ this.#device.serial } )` ];
		if ( error ) lines.push( `  error: ${ error }` );
		if ( page ) lines.push( `  page: "${ page.title }" xr=${ page.xr } vr=${ page.immersiveVR } ar=${ page.immersiveAR } buttons=${ JSON.stringify( page.buttons ) }` );
		if ( xr ) {
			lines.push( `  session: ${ xr.events.map( event => event.type ).join( " > " ) || "none" }, ${ xr.frames } frames` );
			for ( const source of xr.inputSources )
				lines.push( `  input: ${ source.handedness } ${ source.targetRayMode } [ ${ source.profiles.join( ", " ) } ]` );
		}
		lines.push( `  console: ${ this.#console.length } entries, ${ this.#exceptions.length } exceptions` );
		for ( const exception of this.#exceptions ) lines.push( `    ${ exception.text.split( "\n" )[ 0 ] }` );
		lines.push( `  report: ${ join( this.#options.outDir, "report.json" ) }` );
		console.log( lines.join( "\n" ) );
	}
}

const args = parseArgs( process.argv.slice( 2 ) );
const stamp = new Date( ).toISOString( ).replace( /[:.]/g, "-" ).slice( 0, 19 );
const test = new XRTest( {
	url: args.url ?? "http://localhost:3000/",
	serial: `${ args.ip ?? "192.168.137.246" }:${ args[ "adb-port" ] ?? 5555 }`,
	cdpPort: Number( args[ "cdp-port" ] ?? 9333 ),
	vrSeconds: Number( args[ "vr-seconds" ] ?? 5 ),
	vr: !args[ "no-vr" ],
	outDir: join( args.out ?? "test-results", stamp ),
} );
process.exit( await test.run( ) ? 0 : 1 );
