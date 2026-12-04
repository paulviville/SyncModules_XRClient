export default class XRInputListener {
	#xr;
	#session;
	#inputSources;

	// events: buttonDown, buttonUp, buttonHeld, change
	#callbacks = {
		left: {
			0: new Map( ),
			1: new Map( ),
			3: new Map( ),
			4: new Map( ),
			5: new Map( ),
			axes: new Map( ),
		},
		right: {
			0: new Map( ),
			1: new Map( ),
			3: new Map( ),
			4: new Map( ),
			5: new Map( ),
			axes: new Map( ),
		},
	}

	/// left, right: target ray ( pointing ), leftGrip, rightGrip: grip ( holding, controller models )
	#moveCallbacks = {
		head: [ ],
		left: [ ],
		right: [ ],
		leftGrip: [ ],
		rightGrip: [ ],
	}

	#axesCallbacks = {
		left: [ ],
		right: [ ],
	}

	// 0: select, 1: grip, 2: ?, 3: js, 4: a/x, 5: b/y
	#buttons = {
		left: [ false, false, false, false, false, false ],
		right: [ false, false, false, false, false, false ],
	}

	#axes = {
		left: [ 0, 0, 0, -0 ],
		right: [ 0, 0, 0, -0 ],
	}

	#transforms = {
		left: undefined,
		right: undefined,
		head: undefined,
		leftGrip: undefined,
		rightGrip: undefined,
	}

	#eventQueue = [ ];
	#moveQueue = [ ];
	#axesQueue = [ ];

	constructor ( xr ) {
		this.#xr = xr;
	}

	sessionStart ( ) {
		this.#session = this.#xr.getSession( );
		this.#inputSources = this.#session.inputSources;
	}

	sessionEnd ( ) {
	}

	processInputs ( ) {
		for( const inputSource of this.#inputSources ) {
			const hand = inputSource.handedness;
			const gamepad = inputSource.gamepad;

			gamepad.buttons.forEach( ( button, index ) => {
				const pressed = button.pressed;

				if ( this.#buttons[ hand ][ index ] == true && pressed == false ) {
					this.#eventQueue.push( { hand, index, event: "buttonUp" } );
				} else if ( this.#buttons[ hand ][ index ] == false && pressed == true ) {
					this.#eventQueue.push( { hand, index, event: "buttonDown" } );
				} else if ( this.#buttons[ hand ][ index ] == true && pressed == true ) {
					this.#eventQueue.push( { hand, index, event: "buttonHeld" } );
				}

				this.#buttons[ hand ][ index ] = pressed;
			} );

			// console.log(gamepad.axes);
			const axes = [ ...gamepad.axes ];
			// console.log (axes, gamepad.buttons[3] )
			if ( gamepad.buttons[ 3 ].touched ) {
				
				const changed = !( this.#axes[ hand ][ 2 ] == axes[ 2 ]
					&& this.#axes[ hand ][ 3 ] == axes[ 3 ] )
				
				if( changed )
					this.#axesQueue.push( { hand, x: axes[ 2 ], y: axes[ 3 ] } );
			}
			this.#axes[ hand ][ 2 ] = axes[ 2 ]
			this.#axes[ hand ][ 3 ] = axes[ 3 ]


		}


							// for ( const inputSource of inputSources ) {
					// 	const handedness = inputSource.handedness;
					// 	const gamepad = inputSource.gamepad;
					// 	// console.log(inputSource)
					// 	if( gamepad === undefined )
					// 		continue;

					// }
	}

	track ( frame ) {
		const ref = this.#xr.getReferenceSpace( );
		const headPose = frame.getViewerPose( ref );
		if ( headPose ) {
			const { position, orientation } = headPose.transform;
			if ( this.#transforms.head ) {
				
			}

			this.#transforms.head = {
				translation: [ position.x, position.y, position.z ],
				rotation: [ orientation.x, orientation.y, orientation.z, orientation.w ],
			}

			this.#moveQueue.push( { target: "head" } );
		}

		for( const inputSource of this.#inputSources ) {
			const hand = inputSource.handedness;
			// console.log( inputSource.targetRaySpace );

			const pose = frame.getPose( inputSource.targetRaySpace, ref	);
			if ( !pose ) continue;

			const { position, orientation } = pose.transform;
			if ( this.#transforms[ hand ] === undefined ) {
				
			}
			this.#transforms[ hand ] = {
				translation: [ position.x, position.y, position.z ],
				rotation: [ orientation.x, orientation.y, orientation.z, orientation.w ],
			}
			
			this.#moveQueue.push( { target: hand } );

			/// gripSpace is undefined for inputs that cannot be held ( gaze, screen )
			const gripPose = inputSource.gripSpace && frame.getPose( inputSource.gripSpace, ref );
			if ( !gripPose ) continue;

			const grip = gripPose.transform;
			this.#transforms[ `${ hand }Grip` ] = {
				translation: [ grip.position.x, grip.position.y, grip.position.z ],
				rotation: [ grip.orientation.x, grip.orientation.y, grip.orientation.z, grip.orientation.w ],
			}

			this.#moveQueue.push( { target: `${ hand }Grip` } );
		}
	}

	process ( frame ) {
		this.processInputs( );
		this.track( frame );

		this.#eventQueue.forEach( ( { hand, index, event } ) => {
			if ( this.#callbacks[ hand ][ index ].has( event ) ) {
				const callbacks = this.#callbacks[ hand ][ index ].get( event );
				callbacks.forEach( callback => callback( ) );
			}
		} );
		this.#eventQueue.length = 0;

		this.#moveQueue.forEach( ( { target } ) => {
			const callbacks = this.#moveCallbacks[ target ];
			callbacks.forEach( callback => callback( this.#transforms[ target ] ) );
		} );
		this.#moveQueue.length = 0;

		this.#axesQueue.forEach( ( { hand, x, y } ) => {
			const callbacks = this.#axesCallbacks[ hand ];
			callbacks.forEach( callback => callback( x, y ) );
		} );
		this.#axesQueue.length = 0;
	}

	addButtonCallback ( hand, index, event, callback ) {
		if ( !this.#callbacks[ hand ][ index ].has( event ) ) {
			this.#callbacks[ hand ][ index ].set( event, [ ] );
		}

		this.#callbacks[ hand ][ index ].get( event ).push( callback );
	}

	/// head, left, right ( target ray ), leftGrip, rightGrip ( grip )
	addMoveCallback ( target, callback ) {
		this.#moveCallbacks[ target ].push( callback );
	}

	addAxesCallback ( hand, callback ) {
		this.#axesCallbacks[ hand ].push( callback );
	}
}