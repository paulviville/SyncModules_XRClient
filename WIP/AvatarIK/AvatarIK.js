import * as THREE from "../three/three.module.js";

const _a = new THREE.Vector3( );
const _b = new THREE.Vector3( );
const _c = new THREE.Vector3( );
const _v = new THREE.Vector3( );
const _q = new THREE.Quaternion( );
const _chestQ = new THREE.Quaternion( );
const _chestInv = new THREE.Quaternion( );

/// Bone names, matched as name ends ( GLTFLoader removes the ":" of "mixamorig:LeftArm" )
const BONES = Object.freeze( {
	head: "Head",
	left: [ "LeftArm", "LeftForeArm", "LeftHand" ],
	right: [ "RightArm", "RightForeArm", "RightHand" ],
} );

/**
 * @typedef {Object} ArmSettings - chest space: -z forward, +y up, +x right
 * @property {THREE.Quaternion} hold - hand rest orientation ( T-pose, palm down ) to the hand holding a
 * controller with the identity grip pose ( handle along -z, +x right )
 * @property {THREE.Vector3} wrist - wrist position from the grip origin, grip space
 * @property {THREE.Vector3} reach - reference arm direction ( shoulder to wrist )
 * @property {THREE.Vector3} pole - elbow direction for the reference direction, perpendicular to it
 * @property {THREE.Vector3} rest - wrist from the shoulder, arm not tracked
 */

/**
 * Elbow reference of the left arm, x mirrored for the right: hand raised forward and outward, elbow
 * down. For another arm direction the elbow pole is turned by the smallest rotation from the
 * reference direction: continuous everywhere except at the opposite direction ( a direction field on a
 * sphere has at least one singular point ), behind the lower back on the other side, out of reach in
 * practice. A fixed pole flips the elbow when the arm points along it ( or opposite ).
 * @param {number} side - -1 left, +1 right
 * @returns {{ reach: THREE.Vector3, pole: THREE.Vector3 }}
 */
const elbowReference = ( side ) => {
	const reach = new THREE.Vector3( side * 0.5, 0.4, -0.75 ).normalize( );
	const pole = new THREE.Vector3( side * 0.3, -1, 0.2 );
	pole.addScaledVector( reach, -pole.dot( reach ) ).normalize( );
	return { reach, pole };
};

/// reach softened in the last part of the arm length: the elbow stretches out smoothly instead of
/// snapping straight ( the wrist stops short of far targets )
const SOFT_REACH = 0.08;

/// T-pose ( arm along -x for the left, palm down ) to arm forward, palm inward, thumb up ( N ), then
/// the grip of N ( handle along +y ) back to the identity grip: Rx( -90° )
const toN = ( side ) => new THREE.Quaternion( ).setFromAxisAngle( new THREE.Vector3( 0, 0, 1 ), side * -Math.PI / 2 )
	.multiply( new THREE.Quaternion( ).setFromAxisAngle( new THREE.Vector3( 0, 1, 0 ), side * Math.PI / 2 ) );
const GRIP_N = new THREE.Quaternion( ).setFromAxisAngle( new THREE.Vector3( 1, 0, 0 ), -Math.PI / 2 );

/**
 * Settings per arm, side -1 left, +1 right. The wrist offsets put the wrist where it is for a fist
 * closed around the controller handle ( mixamo Y Bot hand, the handle across the middle phalanges ):
 * 11.5 cm from the grip origin ( on the handle axis ), 2.4 cm toward the back of the hand. A handless
 * look ends there, the controller model standing for the hand.
 * @type {Object<string, ArmSettings>}
 */
const ARMS = Object.freeze( {
	left: {
		hold: GRIP_N.clone( ).multiply( toN( -1 ) ),
		wrist: new THREE.Vector3( -0.024, 0.115, 0 ),
		...elbowReference( -1 ),
		rest: new THREE.Vector3( -0.08, -0.5, -0.05 ),
	},
	right: {
		hold: GRIP_N.clone( ).multiply( toN( 1 ) ),
		wrist: new THREE.Vector3( 0.024, 0.115, 0 ),
		...elbowReference( 1 ),
		rest: new THREE.Vector3( 0.08, -0.5, -0.05 ),
	},
} );

/// collapsed head scale ( hidden head: the head vertices shrink to the head joint )
const HIDDEN_SCALE = 1e-3;

/**
 * Upper body pose of a humanoid skeleton ( mixamo bone names ) from the avatar parts:
 * - head bone: rotation of the head part relative to the chest,
 * - arms: two bones IK ( upper arm, forearm ) from the shoulder to the wrist under the hand part
 * ( grip pose ), elbow toward a pole; hand bone: rotation of the hand part.
 *
 * Every solve starts from the rest pose ( bind pose of the glb ): no drift. The skeleton is placed
 * by the chest part ( its look ), facing -z.
 */
export default class AvatarIK {
	#root;
	#head;
	#arms = { }; /// side -> [ upper arm, forearm, hand ] bones
	#rest = new Map( ); /// bone -> rest quaternion and scale

	/**
	 * @param {THREE.Object3D} root - holds the skeleton
	 * @param {THREE.Bone} head
	 * @param {Object<string, THREE.Bone[]>} arms - side -> [ upper arm, forearm, hand ]
	 */
	constructor ( root, head, arms ) {
		this.#root = root;
		this.#head = head;
		this.#arms = arms;

		for ( const bone of [ head, ...arms.left, ...arms.right ] ) {
			this.#rest.set( bone, { quaternion: bone.quaternion.clone( ), scale: bone.scale.clone( ) } );
		}
	}

	/**
	 * @param {THREE.Object3D} root
	 * @returns {AvatarIK|undefined} undefined without the head and arms bones
	 */
	static find ( root ) {
		const bones = [ ];
		root.traverse( ( object ) => {
			if ( object.isBone ) {
				bones.push( object );
			}
		} );

		const bone = ( name ) => bones.find( ( b ) => b.name.endsWith( name ) );
		const head = bone( BONES.head );
		const arms = {
			left: BONES.left.map( bone ),
			right: BONES.right.map( bone ),
		};

		if ( !head || [ ...arms.left, ...arms.right ].includes( undefined ) ) {
			return undefined;
		}

		return new AvatarIK( root, head, arms );
	}

	/** @returns {THREE.Object3D} */
	get root ( ) {
		return this.#root;
	}

	/** @returns {boolean} false once the skeleton left the root ( glb replaced ) */
	get attached ( ) {
		for ( let object = this.#head; object; object = object.parent ) {
			if ( object === this.#root ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * @typedef {Object} IKTargets - world transforms read from the part views
	 * @property {THREE.Object3D} chest - places the skeleton
	 * @property {THREE.Object3D} [head]
	 * @property {THREE.Object3D} [left] - grip pose
	 * @property {THREE.Object3D} [right] - grip pose
	 * @property {boolean} [headHidden] - collapses the head ( own avatar, would block the camera )
	 */

	/**
	 * Poses the skeleton. A missing head keeps the rest head, a missing hand lowers the arm.
	 * @param {IKTargets} targets
	 */
	solve ( { chest, head, left, right, headHidden = false } ) {
		this.#reset( );

		chest.updateWorldMatrix( true, false );
		this.#root.updateWorldMatrix( false, true );
		chest.getWorldQuaternion( _chestQ );
		_chestInv.copy( _chestQ ).invert( );

		if ( head ) {
			/// head world = head part × ( rest head in chest space )
			this.#head.getWorldQuaternion( _q ).premultiply( _chestInv );
			head.updateWorldMatrix( true, false );
			AvatarIK.#setWorldQuaternion( this.#head, head.getWorldQuaternion( new THREE.Quaternion( ) ).multiply( _q ) );
		}
		if ( headHidden ) {
			this.#head.scale.setScalar( HIDDEN_SCALE );
		}
		this.#head.updateWorldMatrix( false, true );

		this.#solveArm( "left", left );
		this.#solveArm( "right", right );
	}

	/** Rest pose of the driven bones. */
	#reset ( ) {
		for ( const [ bone, { quaternion, scale } ] of this.#rest ) {
			bone.quaternion.copy( quaternion );
			bone.scale.copy( scale );
		}
	}

	/**
	 * @param {string} side - left or right
	 * @param {THREE.Object3D} [hand] - grip pose, arm lowered if undefined
	 */
	#solveArm ( side, hand ) {
		const [ upper, fore, wrist ] = this.#arms[ side ];
		const settings = ARMS[ side ];

		/// rest hand orientation in chest space, before the arm moves
		const handRest = wrist.getWorldQuaternion( new THREE.Quaternion( ) ).premultiply( _chestInv );

		const target = new THREE.Vector3( );
		let handQ;
		if ( hand ) {
			hand.updateWorldMatrix( true, false );
			const gripQ = hand.getWorldQuaternion( new THREE.Quaternion( ) );
			hand.getWorldPosition( target ).add( _v.copy( settings.wrist ).applyQuaternion( gripQ ) );
			handQ = gripQ.multiply( settings.hold ).multiply( handRest );
		} else {
			upper.getWorldPosition( target ).add( _v.copy( settings.rest ).applyQuaternion( _chestQ ) );
		}

		upper.getWorldPosition( _a );
		fore.getWorldPosition( _b );
		wrist.getWorldPosition( _c );
		const upperLength = _a.distanceTo( _b );
		const foreLength = _b.distanceTo( _c );

		/// elbow: law of cosines in the plane of the shoulder, the target and the pole
		const direction = target.clone( ).sub( _a );
		const reach = AvatarIK.#softReach( direction.length( ), upperLength + foreLength );
		direction.normalize( );
		const cos = THREE.MathUtils.clamp(
			( upperLength * upperLength + reach * reach - foreLength * foreLength ) / ( 2 * upperLength * reach ), -1, 1
		);

		/// pole of the reference direction, turned with the arm
		const reference = settings.reach.clone( ).applyQuaternion( _chestQ );
		const pole = settings.pole.clone( ).applyQuaternion( _chestQ )
			.applyQuaternion( _q.setFromUnitVectors( reference, direction ) );
		pole.addScaledVector( direction, -pole.dot( direction ) ).normalize( );

		const elbow = _a.clone( )
			.addScaledVector( direction, upperLength * cos )
			.addScaledVector( pole, upperLength * Math.sqrt( 1 - cos * cos ) );

		AvatarIK.#aim( upper, fore, elbow );
		AvatarIK.#aim( fore, wrist, _v.copy( elbow ).addScaledVector( target.sub( elbow ).normalize( ), foreLength ) );

		if ( handQ ) {
			AvatarIK.#setWorldQuaternion( wrist, handQ );
			wrist.updateWorldMatrix( false, true );
		}
	}

	/**
	 * Shoulder to wrist distance: the distance to the target, eased in the last SOFT_REACH part of
	 * the arm length so that it never reaches the full length.
	 * @param {number} distance
	 * @param {number} length - arm length
	 * @returns {number}
	 */
	static #softReach ( distance, length ) {
		const soft = SOFT_REACH * length;
		const start = length - soft;
		if ( distance <= start ) {
			return Math.max( distance, 1e-4 );
		}
		return start + soft * ( 1 - Math.exp( -( distance - start ) / soft ) );
	}

	/**
	 * Turns bone ( smallest rotation ) so that its child goes toward point.
	 * @param {THREE.Bone} bone
	 * @param {THREE.Bone} child
	 * @param {THREE.Vector3} point - world
	 */
	static #aim ( bone, child, point ) {
		bone.getWorldPosition( _a );
		child.getWorldPosition( _b );
		const from = _b.sub( _a ).normalize( );
		const to = _c.copy( point ).sub( _a ).normalize( );

		const worldQ = bone.getWorldQuaternion( new THREE.Quaternion( ) );
		AvatarIK.#setWorldQuaternion( bone, _q.setFromUnitVectors( from, to ).multiply( worldQ ) );
		bone.updateWorldMatrix( false, true );
	}

	/**
	 * @param {THREE.Object3D} object
	 * @param {THREE.Quaternion} worldQ
	 */
	static #setWorldQuaternion ( object, worldQ ) {
		const parentQ = object.parent.getWorldQuaternion( new THREE.Quaternion( ) );
		object.quaternion.copy( parentQ.invert( ).multiply( worldQ ) );
	}
}
