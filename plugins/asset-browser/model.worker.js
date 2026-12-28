/* Built from src/ by `pnpm plugins:build`. Do not edit. eae6ad7ce0a8b181874ac2738f10964e */
(function() {
	// node_modules/.pnpm/three@0.188.0/node_modules/three/build/three.core.js
	var De$1 = `attached`;
	var Pe = 1e3;
	var Fe$1 = 1001;
	var Ie$1 = 1002;
	var Le$1 = 1003;
	var Be$1 = 1005;
	var He$1 = 1006;
	var Ge$1 = 1008;
	var qe$1 = 1009;
	var $e$1 = 1015;
	var et$1 = 1016;
	var ct = 1023;
	var dt = 1028;
	var pt = 1030;
	var nn = 2300;
	var rn = 2301;
	var an = 2302;
	var on = 2303;
	var sn = 2400;
	var cn = 2401;
	var ln = 2402;
	var un = 2500;
	var Sn = `srgb`;
	var Cn = `srgb-linear`;
	var wn = `linear`;
	var Tn = `srgb`;
	var An = 7680;
	var $n = 35044;
	var ur = 2e3;
	function _r(e) {
		for (let t = e.length - 1; t >= 0; --t) if (e[t] >= 65535) return !0;
		return !1;
	}
	var br = {
		Int8Array,
		Uint8Array,
		Uint8ClampedArray,
		Int16Array,
		Uint16Array,
		Int32Array,
		Uint32Array,
		Float32Array,
		Float64Array
	};
	typeof Float16Array < `u` && (br.Float16Array = Float16Array);
	function Sr(e) {
		return ArrayBuffer.isView(e) && !(e instanceof DataView);
	}
	function Cr(e) {
		return document.createElementNS(`http://www.w3.org/1999/xhtml`, e);
	}
	var Tr = {};
	var Er = null;
	function Ar(e) {
		let t = e[0];
		if (typeof t == `string` && t.startsWith(`TSL:`)) {
			let t = e[1];
			t && t.isStackTrace ? e[0] += ` ` + t.getLocation() : e[1] = `Stack trace not available. Enable "THREE.Node.captureStackTrace" to capture stack traces.`;
		}
		return e;
	}
	function N$2(...e) {
		e = Ar(e);
		let t = `THREE.` + e.shift();
		if (Er) Er(`warn`, t, ...e);
		else {
			let n = e[0];
			n && n.isStackTrace ? console.warn(n.getError(t)) : console.warn(t, ...e);
		}
	}
	function P$2(...e) {
		e = Ar(e);
		let t = `THREE.` + e.shift();
		if (Er) Er(`error`, t, ...e);
		else {
			let n = e[0];
			n && n.isStackTrace ? console.error(n.getError(t)) : console.error(t, ...e);
		}
	}
	function jr(...e) {
		let t = e.join(` `);
		t in Tr || (Tr[t] = !0, N$2(...e));
	}
	var Fr = class {
		addEventListener(e, t) {
			this._listeners === void 0 && (this._listeners = {});
			let n = this._listeners;
			n[e] === void 0 && (n[e] = []), n[e].indexOf(t) === -1 && n[e].push(t);
		}
		hasEventListener(e, t) {
			let n = this._listeners;
			return n !== void 0 && n[e] !== void 0 && n[e].indexOf(t) !== -1;
		}
		removeEventListener(e, t) {
			let n = this._listeners;
			if (n === void 0) return;
			let r = n[e];
			if (r !== void 0) {
				let e = r.indexOf(t);
				e !== -1 && r.splice(e, 1);
			}
		}
		dispatchEvent(e) {
			let t = this._listeners;
			if (t === void 0) return;
			let n = t[e.type];
			if (n !== void 0) {
				e.target = this;
				let t = n.slice(0);
				for (let n = 0, r = t.length; n < r; n++) t[n].call(this, e);
				e.target = null;
			}
		}
	};
	var F$2 = `00.01.02.03.04.05.06.07.08.09.0a.0b.0c.0d.0e.0f.10.11.12.13.14.15.16.17.18.19.1a.1b.1c.1d.1e.1f.20.21.22.23.24.25.26.27.28.29.2a.2b.2c.2d.2e.2f.30.31.32.33.34.35.36.37.38.39.3a.3b.3c.3d.3e.3f.40.41.42.43.44.45.46.47.48.49.4a.4b.4c.4d.4e.4f.50.51.52.53.54.55.56.57.58.59.5a.5b.5c.5d.5e.5f.60.61.62.63.64.65.66.67.68.69.6a.6b.6c.6d.6e.6f.70.71.72.73.74.75.76.77.78.79.7a.7b.7c.7d.7e.7f.80.81.82.83.84.85.86.87.88.89.8a.8b.8c.8d.8e.8f.90.91.92.93.94.95.96.97.98.99.9a.9b.9c.9d.9e.9f.a0.a1.a2.a3.a4.a5.a6.a7.a8.a9.aa.ab.ac.ad.ae.af.b0.b1.b2.b3.b4.b5.b6.b7.b8.b9.ba.bb.bc.bd.be.bf.c0.c1.c2.c3.c4.c5.c6.c7.c8.c9.ca.cb.cc.cd.ce.cf.d0.d1.d2.d3.d4.d5.d6.d7.d8.d9.da.db.dc.dd.de.df.e0.e1.e2.e3.e4.e5.e6.e7.e8.e9.ea.eb.ec.ed.ee.ef.f0.f1.f2.f3.f4.f5.f6.f7.f8.f9.fa.fb.fc.fd.fe.ff`.split(`.`);
	var Ir = 1234567;
	var Lr = Math.PI / 180;
	var Rr = 180 / Math.PI;
	function zr() {
		let e = Math.random() * 4294967295 | 0, t = Math.random() * 4294967295 | 0, n = Math.random() * 4294967295 | 0, r = Math.random() * 4294967295 | 0;
		return (F$2[e & 255] + F$2[e >> 8 & 255] + F$2[e >> 16 & 255] + F$2[e >> 24 & 255] + `-` + F$2[t & 255] + F$2[t >> 8 & 255] + `-` + F$2[t >> 16 & 15 | 64] + F$2[t >> 24 & 255] + `-` + F$2[n & 63 | 128] + F$2[n >> 8 & 255] + `-` + F$2[n >> 16 & 255] + F$2[n >> 24 & 255] + F$2[r & 255] + F$2[r >> 8 & 255] + F$2[r >> 16 & 255] + F$2[r >> 24 & 255]).toLowerCase();
	}
	function I$2(e, t, n) {
		return Math.max(t, Math.min(n, e));
	}
	function Br(e, t) {
		return (e % t + t) % t;
	}
	function Vr(e, t, n, r, i) {
		return r + (e - t) * (i - r) / (n - t);
	}
	function Hr(e, t, n) {
		return e === t ? 0 : (n - e) / (t - e);
	}
	function Ur(e, t, n) {
		return (1 - n) * e + n * t;
	}
	function Wr(e, t, n, r) {
		return Ur(e, t, 1 - Math.exp(-n * r));
	}
	function Gr(e, t = 1) {
		return t - Math.abs(Br(e, t * 2) - t);
	}
	function Kr(e, t, n) {
		return e <= t ? 0 : e >= n ? 1 : (e = (e - t) / (n - t), e * e * (3 - 2 * e));
	}
	function qr(e, t, n) {
		return e <= t ? 0 : e >= n ? 1 : (e = (e - t) / (n - t), e * e * e * (e * (e * 6 - 15) + 10));
	}
	function Jr(e, t) {
		return e + Math.floor(Math.random() * (t - e + 1));
	}
	function Yr(e, t) {
		return e + Math.random() * (t - e);
	}
	function Xr(e) {
		return e * (.5 - Math.random());
	}
	function Zr(e) {
		e !== void 0 && (Ir = e);
		let t = Ir += 1831565813;
		return t = Math.imul(t ^ t >>> 15, t | 1), t ^= t + Math.imul(t ^ t >>> 7, t | 61), ((t ^ t >>> 14) >>> 0) / 4294967296;
	}
	function Qr(e) {
		return e * Lr;
	}
	function $r(e) {
		return e * Rr;
	}
	function ei(e) {
		return e > 0 && Number.isInteger(e) && 2 ** Math.round(Math.log2(e)) === e;
	}
	function ti(e) {
		return 2 ** Math.ceil(Math.log2(e));
	}
	function ni(e) {
		return 2 ** Math.floor(Math.log2(e));
	}
	function ri(e, t, n, r, i) {
		let a = Math.cos, o = Math.sin, s = a(n / 2), c = o(n / 2), l = a((t + r) / 2), u = o((t + r) / 2), d = a((t - r) / 2), f = o((t - r) / 2), p = a((r - t) / 2), m = o((r - t) / 2);
		switch (i) {
			case `XYX`:
				e.set(s * u, c * d, c * f, s * l);
				break;
			case `YZY`:
				e.set(c * f, s * u, c * d, s * l);
				break;
			case `ZXZ`:
				e.set(c * d, c * f, s * u, s * l);
				break;
			case `XZX`:
				e.set(s * u, c * m, c * p, s * l);
				break;
			case `YXY`:
				e.set(c * p, s * u, c * m, s * l);
				break;
			case `ZYZ`:
				e.set(c * m, c * p, s * u, s * l);
				break;
			default: N$2(`MathUtils: .setQuaternionFromProperEuler() encountered an unknown order: ` + i);
		}
	}
	function ii(e) {
		switch (e.constructor) {
			case Uint32Array: return 4294967295;
			case Uint16Array: return 65535;
			case Uint8Array:
			case Uint8ClampedArray: return 255;
			case Int32Array: return 2147483647;
			case Int16Array: return 32767;
			case Int8Array: return 127;
			default: return;
		}
	}
	function ai(e, t) {
		if (t.constructor === Float32Array || typeof Float16Array < `u` && t.constructor === Float16Array) return e;
		let n = ii(t);
		if (n === void 0) throw Error(`THREE.MathUtils: Invalid component type.`);
		return Math.max(e / n, -1);
	}
	function oi(e, t) {
		if (t.constructor === Float32Array || typeof Float16Array < `u` && t.constructor === Float16Array) return e;
		let n = ii(t);
		if (n === void 0) throw Error(`THREE.MathUtils: Invalid component type.`);
		return Math.round(e * n);
	}
	var si = {
		DEG2RAD: Lr,
		RAD2DEG: Rr,
		generateUUID: zr,
		clamp: I$2,
		euclideanModulo: Br,
		mapLinear: Vr,
		inverseLerp: Hr,
		lerp: Ur,
		damp: Wr,
		pingpong: Gr,
		smoothstep: Kr,
		smootherstep: qr,
		randInt: Jr,
		randFloat: Yr,
		randFloatSpread: Xr,
		seededRandom: Zr,
		degToRad: Qr,
		radToDeg: $r,
		isPowerOfTwo: ei,
		ceilPowerOfTwo: ti,
		floorPowerOfTwo: ni,
		setQuaternionFromProperEuler: ri,
		normalize: oi,
		denormalize: ai
	};
	var L$2 = class {
		static {
			this.prototype.isVector2 = !0;
		}
		constructor(e = 0, t = 0) {
			this.x = e, this.y = t;
		}
		get width() {
			return this.x;
		}
		set width(e) {
			this.x = e;
		}
		get height() {
			return this.y;
		}
		set height(e) {
			this.y = e;
		}
		set(e, t) {
			return this.x = e, this.y = t, this;
		}
		setScalar(e) {
			return this.x = e, this.y = e, this;
		}
		setX(e) {
			return this.x = e, this;
		}
		setY(e) {
			return this.y = e, this;
		}
		setComponent(e, t) {
			switch (e) {
				case 0:
					this.x = t;
					break;
				case 1:
					this.y = t;
					break;
				default: throw Error(`THREE.Vector2: index is out of range: ` + e);
			}
			return this;
		}
		getComponent(e) {
			switch (e) {
				case 0: return this.x;
				case 1: return this.y;
				default: throw Error(`THREE.Vector2: index is out of range: ` + e);
			}
		}
		clone() {
			return new this.constructor(this.x, this.y);
		}
		copy(e) {
			return this.x = e.x, this.y = e.y, this;
		}
		add(e) {
			return this.x += e.x, this.y += e.y, this;
		}
		addScalar(e) {
			return this.x += e, this.y += e, this;
		}
		addVectors(e, t) {
			return this.x = e.x + t.x, this.y = e.y + t.y, this;
		}
		addScaledVector(e, t) {
			return this.x += e.x * t, this.y += e.y * t, this;
		}
		sub(e) {
			return this.x -= e.x, this.y -= e.y, this;
		}
		subScalar(e) {
			return this.x -= e, this.y -= e, this;
		}
		subVectors(e, t) {
			return this.x = e.x - t.x, this.y = e.y - t.y, this;
		}
		multiply(e) {
			return this.x *= e.x, this.y *= e.y, this;
		}
		multiplyScalar(e) {
			return this.x *= e, this.y *= e, this;
		}
		divide(e) {
			return this.x /= e.x, this.y /= e.y, this;
		}
		divideScalar(e) {
			return this.multiplyScalar(1 / e);
		}
		applyMatrix3(e) {
			let t = this.x, n = this.y, r = e.elements;
			return this.x = r[0] * t + r[3] * n + r[6], this.y = r[1] * t + r[4] * n + r[7], this;
		}
		min(e) {
			return this.x = Math.min(this.x, e.x), this.y = Math.min(this.y, e.y), this;
		}
		max(e) {
			return this.x = Math.max(this.x, e.x), this.y = Math.max(this.y, e.y), this;
		}
		clamp(e, t) {
			return this.x = I$2(this.x, e.x, t.x), this.y = I$2(this.y, e.y, t.y), this;
		}
		clampScalar(e, t) {
			return this.x = I$2(this.x, e, t), this.y = I$2(this.y, e, t), this;
		}
		clampLength(e, t) {
			let n = this.length();
			return this.divideScalar(n || 1).multiplyScalar(I$2(n, e, t));
		}
		floor() {
			return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this;
		}
		ceil() {
			return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this;
		}
		round() {
			return this.x = Math.round(this.x), this.y = Math.round(this.y), this;
		}
		roundToZero() {
			return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this;
		}
		negate() {
			return this.x = -this.x, this.y = -this.y, this;
		}
		dot(e) {
			return this.x * e.x + this.y * e.y;
		}
		cross(e) {
			return this.x * e.y - this.y * e.x;
		}
		lengthSq() {
			return this.x * this.x + this.y * this.y;
		}
		length() {
			return Math.sqrt(this.x * this.x + this.y * this.y);
		}
		manhattanLength() {
			return Math.abs(this.x) + Math.abs(this.y);
		}
		normalize() {
			return this.divideScalar(this.length() || 1);
		}
		angle() {
			return Math.atan2(-this.y, -this.x) + Math.PI;
		}
		angleTo(e) {
			let t = Math.sqrt(this.lengthSq() * e.lengthSq());
			if (t === 0) return Math.PI / 2;
			let n = this.dot(e) / t;
			return Math.acos(I$2(n, -1, 1));
		}
		distanceTo(e) {
			return Math.sqrt(this.distanceToSquared(e));
		}
		distanceToSquared(e) {
			let t = this.x - e.x, n = this.y - e.y;
			return t * t + n * n;
		}
		manhattanDistanceTo(e) {
			return Math.abs(this.x - e.x) + Math.abs(this.y - e.y);
		}
		setLength(e) {
			return this.normalize().multiplyScalar(e);
		}
		lerp(e, t) {
			return this.x += (e.x - this.x) * t, this.y += (e.y - this.y) * t, this;
		}
		lerpVectors(e, t, n) {
			return this.x = e.x + (t.x - e.x) * n, this.y = e.y + (t.y - e.y) * n, this;
		}
		equals(e) {
			return e.x === this.x && e.y === this.y;
		}
		fromArray(e, t = 0) {
			return this.x = e[t], this.y = e[t + 1], this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this.x, e[t + 1] = this.y, e;
		}
		fromBufferAttribute(e, t) {
			return this.x = e.getX(t), this.y = e.getY(t), this;
		}
		rotateAround(e, t) {
			let n = Math.cos(t), r = Math.sin(t), i = this.x - e.x, a = this.y - e.y;
			return this.x = i * n - a * r + e.x, this.y = i * r + a * n + e.y, this;
		}
		random() {
			return this.x = Math.random(), this.y = Math.random(), this;
		}
		*[Symbol.iterator]() {
			yield this.x, yield this.y;
		}
	};
	var ci = class {
		constructor(e = 0, t = 0, n = 0, r = 1) {
			this.isQuaternion = !0, this._x = e, this._y = t, this._z = n, this._w = r;
		}
		static slerpFlat(e, t, n, r, i, a, o) {
			let s = n[r + 0], c = n[r + 1], l = n[r + 2], u = n[r + 3], d = i[a + 0], f = i[a + 1], p = i[a + 2], m = i[a + 3];
			if (u !== m || s !== d || c !== f || l !== p) {
				let e = s * d + c * f + l * p + u * m;
				e < 0 && (d = -d, f = -f, p = -p, m = -m, e = -e);
				let t = 1 - o;
				if (e < .9995) {
					let n = Math.acos(e), r = Math.sin(n);
					t = Math.sin(t * n) / r, o = Math.sin(o * n) / r, s = s * t + d * o, c = c * t + f * o, l = l * t + p * o, u = u * t + m * o;
				} else {
					s = s * t + d * o, c = c * t + f * o, l = l * t + p * o, u = u * t + m * o;
					let e = 1 / Math.sqrt(s * s + c * c + l * l + u * u);
					s *= e, c *= e, l *= e, u *= e;
				}
			}
			e[t] = s, e[t + 1] = c, e[t + 2] = l, e[t + 3] = u;
		}
		static multiplyQuaternionsFlat(e, t, n, r, i, a) {
			let o = n[r], s = n[r + 1], c = n[r + 2], l = n[r + 3], u = i[a], d = i[a + 1], f = i[a + 2], p = i[a + 3];
			return e[t] = o * p + l * u + s * f - c * d, e[t + 1] = s * p + l * d + c * u - o * f, e[t + 2] = c * p + l * f + o * d - s * u, e[t + 3] = l * p - o * u - s * d - c * f, e;
		}
		get x() {
			return this._x;
		}
		set x(e) {
			this._x = e, this._onChangeCallback();
		}
		get y() {
			return this._y;
		}
		set y(e) {
			this._y = e, this._onChangeCallback();
		}
		get z() {
			return this._z;
		}
		set z(e) {
			this._z = e, this._onChangeCallback();
		}
		get w() {
			return this._w;
		}
		set w(e) {
			this._w = e, this._onChangeCallback();
		}
		set(e, t, n, r) {
			return this._x = e, this._y = t, this._z = n, this._w = r, this._onChangeCallback(), this;
		}
		clone() {
			return new this.constructor(this._x, this._y, this._z, this._w);
		}
		copy(e) {
			return this._x = e.x, this._y = e.y, this._z = e.z, this._w = e.w, this._onChangeCallback(), this;
		}
		setFromEuler(e, t = !0) {
			let n = e._x, r = e._y, i = e._z, a = e._order, o = Math.cos, s = Math.sin, c = o(n / 2), l = o(r / 2), u = o(i / 2), d = s(n / 2), f = s(r / 2), p = s(i / 2);
			switch (a) {
				case `XYZ`:
					this._x = d * l * u + c * f * p, this._y = c * f * u - d * l * p, this._z = c * l * p + d * f * u, this._w = c * l * u - d * f * p;
					break;
				case `YXZ`:
					this._x = d * l * u + c * f * p, this._y = c * f * u - d * l * p, this._z = c * l * p - d * f * u, this._w = c * l * u + d * f * p;
					break;
				case `ZXY`:
					this._x = d * l * u - c * f * p, this._y = c * f * u + d * l * p, this._z = c * l * p + d * f * u, this._w = c * l * u - d * f * p;
					break;
				case `ZYX`:
					this._x = d * l * u - c * f * p, this._y = c * f * u + d * l * p, this._z = c * l * p - d * f * u, this._w = c * l * u + d * f * p;
					break;
				case `YZX`:
					this._x = d * l * u + c * f * p, this._y = c * f * u + d * l * p, this._z = c * l * p - d * f * u, this._w = c * l * u - d * f * p;
					break;
				case `XZY`:
					this._x = d * l * u - c * f * p, this._y = c * f * u - d * l * p, this._z = c * l * p + d * f * u, this._w = c * l * u + d * f * p;
					break;
				default: N$2(`Quaternion: .setFromEuler() encountered an unknown order: ` + a);
			}
			return t === !0 && this._onChangeCallback(), this;
		}
		setFromAxisAngle(e, t) {
			let n = t / 2, r = Math.sin(n);
			return this._x = e.x * r, this._y = e.y * r, this._z = e.z * r, this._w = Math.cos(n), this._onChangeCallback(), this;
		}
		setFromRotationMatrix(e) {
			let t = e.elements, n = t[0], r = t[4], i = t[8], a = t[1], o = t[5], s = t[9], c = t[2], l = t[6], u = t[10], d = n + o + u;
			if (d > 0) {
				let e = .5 / Math.sqrt(d + 1);
				this._w = .25 / e, this._x = (l - s) * e, this._y = (i - c) * e, this._z = (a - r) * e;
			} else if (n > o && n > u) {
				let e = 2 * Math.sqrt(1 + n - o - u);
				this._w = (l - s) / e, this._x = .25 * e, this._y = (r + a) / e, this._z = (i + c) / e;
			} else if (o > u) {
				let e = 2 * Math.sqrt(1 + o - n - u);
				this._w = (i - c) / e, this._x = (r + a) / e, this._y = .25 * e, this._z = (s + l) / e;
			} else {
				let e = 2 * Math.sqrt(1 + u - n - o);
				this._w = (a - r) / e, this._x = (i + c) / e, this._y = (s + l) / e, this._z = .25 * e;
			}
			return this._onChangeCallback(), this;
		}
		setFromUnitVectors(e, t) {
			let n = e.dot(t) + 1;
			return n < 1e-8 ? (n = 0, Math.abs(e.x) > Math.abs(e.z) ? (this._x = -e.y, this._y = e.x, this._z = 0, this._w = n) : (this._x = 0, this._y = -e.z, this._z = e.y, this._w = n)) : (this._x = e.y * t.z - e.z * t.y, this._y = e.z * t.x - e.x * t.z, this._z = e.x * t.y - e.y * t.x, this._w = n), this.normalize();
		}
		angleTo(e) {
			return 2 * Math.acos(Math.abs(I$2(this.dot(e), -1, 1)));
		}
		rotateTowards(e, t) {
			let n = this.angleTo(e);
			if (n === 0) return this;
			let r = Math.min(1, t / n);
			return this.slerp(e, r), this;
		}
		identity() {
			return this.set(0, 0, 0, 1);
		}
		invert() {
			return this.conjugate();
		}
		conjugate() {
			return this._x *= -1, this._y *= -1, this._z *= -1, this._onChangeCallback(), this;
		}
		dot(e) {
			return this._x * e._x + this._y * e._y + this._z * e._z + this._w * e._w;
		}
		lengthSq() {
			return this._x * this._x + this._y * this._y + this._z * this._z + this._w * this._w;
		}
		length() {
			return Math.sqrt(this._x * this._x + this._y * this._y + this._z * this._z + this._w * this._w);
		}
		normalize() {
			let e = this.length();
			return e === 0 ? (this._x = 0, this._y = 0, this._z = 0, this._w = 1) : (e = 1 / e, this._x *= e, this._y *= e, this._z *= e, this._w *= e), this._onChangeCallback(), this;
		}
		multiply(e) {
			return this.multiplyQuaternions(this, e);
		}
		premultiply(e) {
			return this.multiplyQuaternions(e, this);
		}
		multiplyQuaternions(e, t) {
			let n = e._x, r = e._y, i = e._z, a = e._w, o = t._x, s = t._y, c = t._z, l = t._w;
			return this._x = n * l + a * o + r * c - i * s, this._y = r * l + a * s + i * o - n * c, this._z = i * l + a * c + n * s - r * o, this._w = a * l - n * o - r * s - i * c, this._onChangeCallback(), this;
		}
		slerp(e, t) {
			let n = e._x, r = e._y, i = e._z, a = e._w, o = this.dot(e);
			o < 0 && (n = -n, r = -r, i = -i, a = -a, o = -o);
			let s = 1 - t;
			if (o < .9995) {
				let e = Math.acos(o), c = Math.sin(e);
				s = Math.sin(s * e) / c, t = Math.sin(t * e) / c, this._x = this._x * s + n * t, this._y = this._y * s + r * t, this._z = this._z * s + i * t, this._w = this._w * s + a * t, this._onChangeCallback();
			} else this._x = this._x * s + n * t, this._y = this._y * s + r * t, this._z = this._z * s + i * t, this._w = this._w * s + a * t, this.normalize();
			return this;
		}
		slerpQuaternions(e, t, n) {
			return this.copy(e).slerp(t, n);
		}
		random() {
			let e = 2 * Math.PI * Math.random(), t = 2 * Math.PI * Math.random(), n = Math.random(), r = Math.sqrt(1 - n), i = Math.sqrt(n);
			return this.set(r * Math.sin(e), r * Math.cos(e), i * Math.sin(t), i * Math.cos(t));
		}
		equals(e) {
			return e._x === this._x && e._y === this._y && e._z === this._z && e._w === this._w;
		}
		fromArray(e, t = 0) {
			return this._x = e[t], this._y = e[t + 1], this._z = e[t + 2], this._w = e[t + 3], this._onChangeCallback(), this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this._x, e[t + 1] = this._y, e[t + 2] = this._z, e[t + 3] = this._w, e;
		}
		fromBufferAttribute(e, t) {
			return this._x = e.getX(t), this._y = e.getY(t), this._z = e.getZ(t), this._w = e.getW(t), this._onChangeCallback(), this;
		}
		toJSON() {
			return this.toArray();
		}
		_onChange(e) {
			return this._onChangeCallback = e, this;
		}
		_onChangeCallback() {}
		*[Symbol.iterator]() {
			yield this._x, yield this._y, yield this._z, yield this._w;
		}
	};
	var R$3 = class {
		static {
			this.prototype.isVector3 = !0;
		}
		constructor(e = 0, t = 0, n = 0) {
			this.x = e, this.y = t, this.z = n;
		}
		set(e, t, n) {
			return n === void 0 && (n = this.z), this.x = e, this.y = t, this.z = n, this;
		}
		setScalar(e) {
			return this.x = e, this.y = e, this.z = e, this;
		}
		setX(e) {
			return this.x = e, this;
		}
		setY(e) {
			return this.y = e, this;
		}
		setZ(e) {
			return this.z = e, this;
		}
		setComponent(e, t) {
			switch (e) {
				case 0:
					this.x = t;
					break;
				case 1:
					this.y = t;
					break;
				case 2:
					this.z = t;
					break;
				default: throw Error(`THREE.Vector3: index is out of range: ` + e);
			}
			return this;
		}
		getComponent(e) {
			switch (e) {
				case 0: return this.x;
				case 1: return this.y;
				case 2: return this.z;
				default: throw Error(`THREE.Vector3: index is out of range: ` + e);
			}
		}
		clone() {
			return new this.constructor(this.x, this.y, this.z);
		}
		copy(e) {
			return this.x = e.x, this.y = e.y, this.z = e.z, this;
		}
		add(e) {
			return this.x += e.x, this.y += e.y, this.z += e.z, this;
		}
		addScalar(e) {
			return this.x += e, this.y += e, this.z += e, this;
		}
		addVectors(e, t) {
			return this.x = e.x + t.x, this.y = e.y + t.y, this.z = e.z + t.z, this;
		}
		addScaledVector(e, t) {
			return this.x += e.x * t, this.y += e.y * t, this.z += e.z * t, this;
		}
		sub(e) {
			return this.x -= e.x, this.y -= e.y, this.z -= e.z, this;
		}
		subScalar(e) {
			return this.x -= e, this.y -= e, this.z -= e, this;
		}
		subVectors(e, t) {
			return this.x = e.x - t.x, this.y = e.y - t.y, this.z = e.z - t.z, this;
		}
		multiply(e) {
			return this.x *= e.x, this.y *= e.y, this.z *= e.z, this;
		}
		multiplyScalar(e) {
			return this.x *= e, this.y *= e, this.z *= e, this;
		}
		multiplyVectors(e, t) {
			return this.x = e.x * t.x, this.y = e.y * t.y, this.z = e.z * t.z, this;
		}
		applyEuler(e) {
			return this.applyQuaternion(ui.setFromEuler(e));
		}
		applyAxisAngle(e, t) {
			return this.applyQuaternion(ui.setFromAxisAngle(e, t));
		}
		applyMatrix3(e) {
			let t = this.x, n = this.y, r = this.z, i = e.elements;
			return this.x = i[0] * t + i[3] * n + i[6] * r, this.y = i[1] * t + i[4] * n + i[7] * r, this.z = i[2] * t + i[5] * n + i[8] * r, this;
		}
		applyNormalMatrix(e) {
			return this.applyMatrix3(e).normalize();
		}
		applyMatrix4(e) {
			let t = this.x, n = this.y, r = this.z, i = e.elements, a = 1 / (i[3] * t + i[7] * n + i[11] * r + i[15]);
			return this.x = (i[0] * t + i[4] * n + i[8] * r + i[12]) * a, this.y = (i[1] * t + i[5] * n + i[9] * r + i[13]) * a, this.z = (i[2] * t + i[6] * n + i[10] * r + i[14]) * a, this;
		}
		applyQuaternion(e) {
			let t = this.x, n = this.y, r = this.z, i = e.x, a = e.y, o = e.z, s = e.w, c = 2 * (a * r - o * n), l = 2 * (o * t - i * r), u = 2 * (i * n - a * t);
			return this.x = t + s * c + a * u - o * l, this.y = n + s * l + o * c - i * u, this.z = r + s * u + i * l - a * c, this;
		}
		project(e) {
			return this.applyMatrix4(e.matrixWorldInverse).applyMatrix4(e.projectionMatrix);
		}
		unproject(e) {
			return this.applyMatrix4(e.projectionMatrixInverse).applyMatrix4(e.matrixWorld);
		}
		transformDirection(e) {
			let t = this.x, n = this.y, r = this.z, i = e.elements;
			return this.x = i[0] * t + i[4] * n + i[8] * r, this.y = i[1] * t + i[5] * n + i[9] * r, this.z = i[2] * t + i[6] * n + i[10] * r, this.normalize();
		}
		divide(e) {
			return this.x /= e.x, this.y /= e.y, this.z /= e.z, this;
		}
		divideScalar(e) {
			return this.multiplyScalar(1 / e);
		}
		min(e) {
			return this.x = Math.min(this.x, e.x), this.y = Math.min(this.y, e.y), this.z = Math.min(this.z, e.z), this;
		}
		max(e) {
			return this.x = Math.max(this.x, e.x), this.y = Math.max(this.y, e.y), this.z = Math.max(this.z, e.z), this;
		}
		clamp(e, t) {
			return this.x = I$2(this.x, e.x, t.x), this.y = I$2(this.y, e.y, t.y), this.z = I$2(this.z, e.z, t.z), this;
		}
		clampScalar(e, t) {
			return this.x = I$2(this.x, e, t), this.y = I$2(this.y, e, t), this.z = I$2(this.z, e, t), this;
		}
		clampLength(e, t) {
			let n = this.length();
			return this.divideScalar(n || 1).multiplyScalar(I$2(n, e, t));
		}
		floor() {
			return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this.z = Math.floor(this.z), this;
		}
		ceil() {
			return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this.z = Math.ceil(this.z), this;
		}
		round() {
			return this.x = Math.round(this.x), this.y = Math.round(this.y), this.z = Math.round(this.z), this;
		}
		roundToZero() {
			return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this.z = Math.trunc(this.z), this;
		}
		negate() {
			return this.x = -this.x, this.y = -this.y, this.z = -this.z, this;
		}
		dot(e) {
			return this.x * e.x + this.y * e.y + this.z * e.z;
		}
		lengthSq() {
			return this.x * this.x + this.y * this.y + this.z * this.z;
		}
		length() {
			return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
		}
		manhattanLength() {
			return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z);
		}
		normalize() {
			return this.divideScalar(this.length() || 1);
		}
		setLength(e) {
			return this.normalize().multiplyScalar(e);
		}
		lerp(e, t) {
			return this.x += (e.x - this.x) * t, this.y += (e.y - this.y) * t, this.z += (e.z - this.z) * t, this;
		}
		lerpVectors(e, t, n) {
			return this.x = e.x + (t.x - e.x) * n, this.y = e.y + (t.y - e.y) * n, this.z = e.z + (t.z - e.z) * n, this;
		}
		cross(e) {
			return this.crossVectors(this, e);
		}
		crossVectors(e, t) {
			let n = e.x, r = e.y, i = e.z, a = t.x, o = t.y, s = t.z;
			return this.x = r * s - i * o, this.y = i * a - n * s, this.z = n * o - r * a, this;
		}
		projectOnVector(e) {
			let t = e.lengthSq();
			if (t === 0) return this.set(0, 0, 0);
			let n = e.dot(this) / t;
			return this.copy(e).multiplyScalar(n);
		}
		projectOnPlane(e) {
			return li.copy(this).projectOnVector(e), this.sub(li);
		}
		reflect(e) {
			return this.sub(li.copy(e).multiplyScalar(2 * this.dot(e)));
		}
		angleTo(e) {
			let t = Math.sqrt(this.lengthSq() * e.lengthSq());
			if (t === 0) return Math.PI / 2;
			let n = this.dot(e) / t;
			return Math.acos(I$2(n, -1, 1));
		}
		distanceTo(e) {
			return Math.sqrt(this.distanceToSquared(e));
		}
		distanceToSquared(e) {
			let t = this.x - e.x, n = this.y - e.y, r = this.z - e.z;
			return t * t + n * n + r * r;
		}
		manhattanDistanceTo(e) {
			return Math.abs(this.x - e.x) + Math.abs(this.y - e.y) + Math.abs(this.z - e.z);
		}
		setFromSpherical(e) {
			return this.setFromSphericalCoords(e.radius, e.phi, e.theta);
		}
		setFromSphericalCoords(e, t, n) {
			let r = Math.sin(t) * e;
			return this.x = r * Math.sin(n), this.y = Math.cos(t) * e, this.z = r * Math.cos(n), this;
		}
		setFromCylindrical(e) {
			return this.setFromCylindricalCoords(e.radius, e.theta, e.y);
		}
		setFromCylindricalCoords(e, t, n) {
			return this.x = e * Math.sin(t), this.y = n, this.z = e * Math.cos(t), this;
		}
		setFromMatrixPosition(e) {
			let t = e.elements;
			return this.x = t[12], this.y = t[13], this.z = t[14], this;
		}
		setFromMatrixScale(e) {
			let t = this.setFromMatrixColumn(e, 0).length(), n = this.setFromMatrixColumn(e, 1).length(), r = this.setFromMatrixColumn(e, 2).length();
			return this.x = t, this.y = n, this.z = r, this;
		}
		setFromMatrixColumn(e, t) {
			return this.fromArray(e.elements, t * 4);
		}
		setFromMatrix3Column(e, t) {
			return this.fromArray(e.elements, t * 3);
		}
		setFromEuler(e) {
			return this.x = e._x, this.y = e._y, this.z = e._z, this;
		}
		setFromColor(e) {
			return this.x = e.r, this.y = e.g, this.z = e.b, this;
		}
		equals(e) {
			return e.x === this.x && e.y === this.y && e.z === this.z;
		}
		fromArray(e, t = 0) {
			return this.x = e[t], this.y = e[t + 1], this.z = e[t + 2], this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this.x, e[t + 1] = this.y, e[t + 2] = this.z, e;
		}
		fromBufferAttribute(e, t) {
			return this.x = e.getX(t), this.y = e.getY(t), this.z = e.getZ(t), this;
		}
		random() {
			return this.x = Math.random(), this.y = Math.random(), this.z = Math.random(), this;
		}
		randomDirection() {
			let e = Math.random() * Math.PI * 2, t = Math.random() * 2 - 1, n = Math.sqrt(1 - t * t);
			return this.x = n * Math.cos(e), this.y = t, this.z = n * Math.sin(e), this;
		}
		*[Symbol.iterator]() {
			yield this.x, yield this.y, yield this.z;
		}
	};
	var li = new R$3();
	var ui = new ci();
	var di = class {
		static {
			this.prototype.isMatrix3 = !0;
		}
		constructor(e, t, n, r, i, a, o, s, c) {
			this.elements = [
				1,
				0,
				0,
				0,
				1,
				0,
				0,
				0,
				1
			], e !== void 0 && this.set(e, t, n, r, i, a, o, s, c);
		}
		set(e, t, n, r, i, a, o, s, c) {
			let l = this.elements;
			return l[0] = e, l[1] = r, l[2] = o, l[3] = t, l[4] = i, l[5] = s, l[6] = n, l[7] = a, l[8] = c, this;
		}
		identity() {
			return this.set(1, 0, 0, 0, 1, 0, 0, 0, 1), this;
		}
		copy(e) {
			let t = this.elements, n = e.elements;
			return t[0] = n[0], t[1] = n[1], t[2] = n[2], t[3] = n[3], t[4] = n[4], t[5] = n[5], t[6] = n[6], t[7] = n[7], t[8] = n[8], this;
		}
		extractBasis(e, t, n) {
			return e.setFromMatrix3Column(this, 0), t.setFromMatrix3Column(this, 1), n.setFromMatrix3Column(this, 2), this;
		}
		setFromMatrix4(e) {
			let t = e.elements;
			return this.set(t[0], t[4], t[8], t[1], t[5], t[9], t[2], t[6], t[10]), this;
		}
		multiply(e) {
			return this.multiplyMatrices(this, e);
		}
		premultiply(e) {
			return this.multiplyMatrices(e, this);
		}
		multiplyMatrices(e, t) {
			let n = e.elements, r = t.elements, i = this.elements, a = n[0], o = n[3], s = n[6], c = n[1], l = n[4], u = n[7], d = n[2], f = n[5], p = n[8], m = r[0], h = r[3], g = r[6], _ = r[1], v = r[4], y = r[7], b = r[2], x = r[5], S = r[8];
			return i[0] = a * m + o * _ + s * b, i[3] = a * h + o * v + s * x, i[6] = a * g + o * y + s * S, i[1] = c * m + l * _ + u * b, i[4] = c * h + l * v + u * x, i[7] = c * g + l * y + u * S, i[2] = d * m + f * _ + p * b, i[5] = d * h + f * v + p * x, i[8] = d * g + f * y + p * S, this;
		}
		multiplyScalar(e) {
			let t = this.elements;
			return t[0] *= e, t[3] *= e, t[6] *= e, t[1] *= e, t[4] *= e, t[7] *= e, t[2] *= e, t[5] *= e, t[8] *= e, this;
		}
		determinant() {
			let e = this.elements, t = e[0], n = e[1], r = e[2], i = e[3], a = e[4], o = e[5], s = e[6], c = e[7], l = e[8];
			return t * a * l - t * o * c - n * i * l + n * o * s + r * i * c - r * a * s;
		}
		invert() {
			let e = this.elements, t = e[0], n = e[1], r = e[2], i = e[3], a = e[4], o = e[5], s = e[6], c = e[7], l = e[8], u = l * a - o * c, d = o * s - l * i, f = c * i - a * s, p = t * u + n * d + r * f;
			if (p === 0) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0);
			let m = 1 / p;
			return e[0] = u * m, e[1] = (r * c - l * n) * m, e[2] = (o * n - r * a) * m, e[3] = d * m, e[4] = (l * t - r * s) * m, e[5] = (r * i - o * t) * m, e[6] = f * m, e[7] = (n * s - c * t) * m, e[8] = (a * t - n * i) * m, this;
		}
		transpose() {
			let e, t = this.elements;
			return e = t[1], t[1] = t[3], t[3] = e, e = t[2], t[2] = t[6], t[6] = e, e = t[5], t[5] = t[7], t[7] = e, this;
		}
		getNormalMatrix(e) {
			return this.setFromMatrix4(e).invert().transpose();
		}
		transposeIntoArray(e) {
			let t = this.elements;
			return e[0] = t[0], e[1] = t[3], e[2] = t[6], e[3] = t[1], e[4] = t[4], e[5] = t[7], e[6] = t[2], e[7] = t[5], e[8] = t[8], this;
		}
		setUvTransform(e, t, n, r, i, a, o) {
			let s = Math.cos(i), c = Math.sin(i);
			return this.set(n * s, n * c, -n * (s * a + c * o) + a + e, -r * c, r * s, -r * (-c * a + s * o) + o + t, 0, 0, 1), this;
		}
		scale(e, t) {
			return jr(`Matrix3: .scale() is deprecated. Use .makeScale() instead.`), this.premultiply(fi.makeScale(e, t)), this;
		}
		rotate(e) {
			return jr(`Matrix3: .rotate() is deprecated. Use .makeRotation() instead.`), this.premultiply(fi.makeRotation(-e)), this;
		}
		translate(e, t) {
			return jr(`Matrix3: .translate() is deprecated. Use .makeTranslation() instead.`), this.premultiply(fi.makeTranslation(e, t)), this;
		}
		makeTranslation(e, t) {
			return e.isVector2 ? this.set(1, 0, e.x, 0, 1, e.y, 0, 0, 1) : this.set(1, 0, e, 0, 1, t, 0, 0, 1), this;
		}
		makeRotation(e) {
			let t = Math.cos(e), n = Math.sin(e);
			return this.set(t, -n, 0, n, t, 0, 0, 0, 1), this;
		}
		makeScale(e, t) {
			return this.set(e, 0, 0, 0, t, 0, 0, 0, 1), this;
		}
		equals(e) {
			let t = this.elements, n = e.elements;
			for (let e = 0; e < 9; e++) if (t[e] !== n[e]) return !1;
			return !0;
		}
		fromArray(e, t = 0) {
			for (let n = 0; n < 9; n++) this.elements[n] = e[n + t];
			return this;
		}
		toArray(e = [], t = 0) {
			let n = this.elements;
			return e[t] = n[0], e[t + 1] = n[1], e[t + 2] = n[2], e[t + 3] = n[3], e[t + 4] = n[4], e[t + 5] = n[5], e[t + 6] = n[6], e[t + 7] = n[7], e[t + 8] = n[8], e;
		}
		clone() {
			return new this.constructor().fromArray(this.elements);
		}
	};
	var fi = new di();
	var pi = new di().set(.4123908, .3575843, .1804808, .212639, .7151687, .0721923, .0193308, .1191948, .9505322);
	var mi = new di().set(3.2409699, -1.5373832, -.4986108, -.9692436, 1.8759675, .0415551, .0556301, -.203977, 1.0569715);
	function hi() {
		let e = {
			enabled: !0,
			workingColorSpace: Cn,
			spaces: {},
			convert: function(e, t, n) {
				return this.enabled === !1 || t === n || !t || !n || (this.spaces[t].transfer === "srgb" && (e.r = _i(e.r), e.g = _i(e.g), e.b = _i(e.b)), this.spaces[t].primaries !== this.spaces[n].primaries && (e.applyMatrix3(this.spaces[t].toXYZ), e.applyMatrix3(this.spaces[n].fromXYZ)), this.spaces[n].transfer === "srgb" && (e.r = vi(e.r), e.g = vi(e.g), e.b = vi(e.b))), e;
			},
			workingToColorSpace: function(e, t) {
				return this.convert(e, this.workingColorSpace, t);
			},
			colorSpaceToWorking: function(e, t) {
				return this.convert(e, t, this.workingColorSpace);
			},
			getPrimaries: function(e) {
				return this.spaces[e].primaries;
			},
			getTransfer: function(e) {
				return e === `` ? wn : this.spaces[e].transfer;
			},
			getToneMappingMode: function(e) {
				return this.spaces[e].outputColorSpaceConfig.toneMappingMode || `standard`;
			},
			getLuminanceCoefficients: function(e, t = this.workingColorSpace) {
				return e.fromArray(this.spaces[t].luminanceCoefficients);
			},
			define: function(e) {
				Object.assign(this.spaces, e);
			},
			_getMatrix: function(e, t, n) {
				return e.copy(this.spaces[n].fromXYZ).multiply(this.spaces[t].toXYZ);
			},
			_getDrawingBufferColorSpace: function(e) {
				return this.spaces[e].outputColorSpaceConfig.drawingBufferColorSpace;
			},
			_getUnpackColorSpace: function(e = this.workingColorSpace) {
				return this.spaces[e].workingColorSpaceConfig.unpackColorSpace;
			}
		}, t = [
			.64,
			.33,
			.3,
			.6,
			.15,
			.06
		], n = [
			.2126,
			.7152,
			.0722
		], r = [.3127, .329];
		return e.define({
			[Cn]: {
				primaries: t,
				whitePoint: r,
				transfer: wn,
				toXYZ: pi,
				fromXYZ: mi,
				luminanceCoefficients: n,
				workingColorSpaceConfig: { unpackColorSpace: Sn },
				outputColorSpaceConfig: { drawingBufferColorSpace: Sn }
			},
			[Sn]: {
				primaries: t,
				whitePoint: r,
				transfer: Tn,
				toXYZ: pi,
				fromXYZ: mi,
				luminanceCoefficients: n,
				outputColorSpaceConfig: { drawingBufferColorSpace: Sn }
			}
		}), e;
	}
	var gi = hi();
	function _i(e) {
		return e < .04045 ? e * .0773993808 : (e * .9478672986 + .0521327014) ** 2.4;
	}
	function vi(e) {
		return e < .0031308 ? e * 12.92 : 1.055 * e ** .41666 - .055;
	}
	var yi;
	var bi = class {
		static getDataURL(e, t = `image/png`) {
			if (/^data:/i.test(e.src) || typeof HTMLCanvasElement > `u`) return e.src;
			let n;
			if (e instanceof HTMLCanvasElement) n = e;
			else {
				yi === void 0 && (yi = Cr(`canvas`)), yi.width = e.width, yi.height = e.height;
				let t = yi.getContext(`2d`);
				e instanceof ImageData ? t.putImageData(e, 0, 0) : t.drawImage(e, 0, 0, e.width, e.height), n = yi;
			}
			return n.toDataURL(t);
		}
		static sRGBToLinear(e) {
			if (typeof HTMLImageElement < `u` && e instanceof HTMLImageElement || typeof HTMLCanvasElement < `u` && e instanceof HTMLCanvasElement || typeof ImageBitmap < `u` && e instanceof ImageBitmap) {
				let t = Cr(`canvas`);
				t.width = e.width, t.height = e.height;
				let n = t.getContext(`2d`);
				n.drawImage(e, 0, 0, e.width, e.height);
				let r = n.getImageData(0, 0, e.width, e.height), i = r.data;
				for (let e = 0; e < i.length; e++) i[e] = _i(i[e] / 255) * 255;
				return n.putImageData(r, 0, 0), t;
			}
			if (e.data) {
				let t = e.data.slice(0);
				for (let e = 0; e < t.length; e++) t instanceof Uint8Array || t instanceof Uint8ClampedArray ? t[e] = Math.floor(_i(t[e] / 255) * 255) : t[e] = _i(t[e]);
				return {
					data: t,
					width: e.width,
					height: e.height
				};
			}
			return N$2(`ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied.`), e;
		}
	};
	var xi = 0;
	var Si = class {
		constructor(e = null) {
			this.isTextureSource = !0, Object.defineProperty(this, "id", { value: xi++ }), this.uuid = zr(), this.data = e, this.dataReady = !0, this.version = 0;
		}
		getSize(e) {
			let t = this.data;
			return typeof HTMLVideoElement < `u` && t instanceof HTMLVideoElement ? e.set(t.videoWidth, t.videoHeight, 0) : typeof VideoFrame < `u` && t instanceof VideoFrame ? e.set(t.displayWidth, t.displayHeight, 0) : t === null ? e.set(0, 0, 0) : e.set(t.width || 0, t.height || 0, t.depth || 0), e;
		}
		set needsUpdate(e) {
			e === !0 && this.version++;
		}
		toJSON(e) {
			let t = e === void 0 || typeof e == `string`;
			if (!t && e.images[this.uuid] !== void 0) return e.images[this.uuid];
			let n = {
				uuid: this.uuid,
				url: ``
			}, r = this.data;
			if (r !== null) {
				let e;
				if (Array.isArray(r)) {
					e = [];
					for (let t = 0, n = r.length; t < n; t++) r[t].isDataTexture ? e.push(Ci(r[t].image)) : e.push(Ci(r[t]));
				} else e = Ci(r);
				n.url = e;
			}
			return t || (e.images[this.uuid] = n), n;
		}
	};
	function Ci(e) {
		return typeof HTMLImageElement < `u` && e instanceof HTMLImageElement || typeof HTMLCanvasElement < `u` && e instanceof HTMLCanvasElement || typeof ImageBitmap < `u` && e instanceof ImageBitmap ? bi.getDataURL(e) : e.data ? {
			data: Array.from(e.data),
			width: e.width,
			height: e.height,
			type: e.data.constructor.name
		} : (N$2(`Texture: Unable to serialize Texture.`), {});
	}
	var Ti = 0;
	var Ei = new R$3();
	var z$4 = class z$4 extends Fr {
		constructor(e = z$4.DEFAULT_IMAGE, t = z$4.DEFAULT_MAPPING, n = Fe$1, r = Fe$1, i = He$1, a = Ge$1, o = ct, s = qe$1, c = z$4.DEFAULT_ANISOTROPY, l = ``) {
			super(), this.isTexture = !0, Object.defineProperty(this, "id", { value: Ti++ }), this.uuid = zr(), this.name = ``, this.source = new Si(e), this.mipmaps = [], this.mapping = t, this.channel = 0, this.wrapS = n, this.wrapT = r, this.magFilter = i, this.minFilter = a, this.anisotropy = c, this.format = o, this.internalFormat = null, this.type = s, this.offset = new L$2(0, 0), this.repeat = new L$2(1, 1), this.center = new L$2(0, 0), this.rotation = 0, this.matrixAutoUpdate = !0, this.matrix = new di(), this.generateMipmaps = !0, this.mipmapsAutoUpdate = !0, this.premultiplyAlpha = !1, this.flipY = !0, this.unpackAlignment = 4, this.colorSpace = l, this.userData = {}, this.updateRanges = [], this.version = 0, this.onUpdate = null, this.renderTarget = null, this.isRenderTargetTexture = !1, this.isArrayTexture = !!(e && e.depth && e.depth > 1), this.pmremVersion = 0, this.isPMREMTexture = !1, this.normalized = !1;
		}
		get width() {
			return this.source.getSize(Ei).x;
		}
		get height() {
			return this.source.getSize(Ei).y;
		}
		get depth() {
			return this.source.getSize(Ei).z;
		}
		get image() {
			return this.source.data;
		}
		set image(e) {
			this.source.data = e;
		}
		updateMatrix() {
			this.matrix.setUvTransform(this.offset.x, this.offset.y, this.repeat.x, this.repeat.y, this.rotation, this.center.x, this.center.y);
		}
		addUpdateRange(e, t) {
			this.updateRanges.push({
				start: e,
				count: t
			});
		}
		clearUpdateRanges() {
			this.updateRanges.length = 0;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			return this.name = e.name, this.source = e.source, this.mipmaps = e.mipmaps.slice(0), this.mapping = e.mapping, this.channel = e.channel, this.wrapS = e.wrapS, this.wrapT = e.wrapT, this.magFilter = e.magFilter, this.minFilter = e.minFilter, this.anisotropy = e.anisotropy, this.format = e.format, this.internalFormat = e.internalFormat, this.type = e.type, this.normalized = e.normalized, this.offset.copy(e.offset), this.repeat.copy(e.repeat), this.center.copy(e.center), this.rotation = e.rotation, this.matrixAutoUpdate = e.matrixAutoUpdate, this.matrix.copy(e.matrix), this.generateMipmaps = e.generateMipmaps, this.mipmapsAutoUpdate = e.mipmapsAutoUpdate, this.premultiplyAlpha = e.premultiplyAlpha, this.flipY = e.flipY, this.unpackAlignment = e.unpackAlignment, this.colorSpace = e.colorSpace, this.renderTarget = e.renderTarget, this.isRenderTargetTexture = e.isRenderTargetTexture, this.isPMREMTexture = e.isPMREMTexture, this.isArrayTexture = e.isArrayTexture, this.userData = JSON.parse(JSON.stringify(e.userData)), this.needsUpdate = !0, this;
		}
		setValues(e) {
			for (let t in e) {
				let n = e[t];
				if (n === void 0) {
					N$2(`Texture.setValues(): parameter '${t}' has value of undefined.`);
					continue;
				}
				let r = this[t];
				r === void 0 ? N$2(`Texture.setValues(): property '${t}' does not exist.`) : r && n && r.isVector2 && n.isVector2 || r && n && r.isVector3 && n.isVector3 || r && n && r.isMatrix3 && n.isMatrix3 ? r.copy(n) : this[t] = n;
			}
		}
		toJSON(e) {
			let t = e === void 0 || typeof e == `string`;
			if (!t && e.textures[this.uuid] !== void 0) return e.textures[this.uuid];
			let n = {
				metadata: {
					version: 4.7,
					type: `Texture`,
					generator: `Texture.toJSON`
				},
				uuid: this.uuid,
				name: this.name,
				image: this.source.toJSON(e).uuid,
				mapping: this.mapping,
				channel: this.channel,
				repeat: [this.repeat.x, this.repeat.y],
				offset: [this.offset.x, this.offset.y],
				center: [this.center.x, this.center.y],
				rotation: this.rotation,
				wrap: [this.wrapS, this.wrapT],
				format: this.format,
				internalFormat: this.internalFormat,
				type: this.type,
				normalized: this.normalized,
				colorSpace: this.colorSpace,
				minFilter: this.minFilter,
				magFilter: this.magFilter,
				anisotropy: this.anisotropy,
				flipY: this.flipY,
				generateMipmaps: this.generateMipmaps,
				mipmapsAutoUpdate: this.mipmapsAutoUpdate,
				premultiplyAlpha: this.premultiplyAlpha,
				unpackAlignment: this.unpackAlignment
			};
			return Object.keys(this.userData).length > 0 && (n.userData = this.userData), t || (e.textures[this.uuid] = n), n;
		}
		dispose() {
			this.dispatchEvent({ type: `dispose` });
		}
		transformUv(e) {
			if (this.mapping !== 300) return e;
			if (e.applyMatrix3(this.matrix), e.x < 0 || e.x > 1) switch (this.wrapS) {
				case Pe:
					e.x -= Math.floor(e.x);
					break;
				case Fe$1:
					e.x = e.x < 0 ? 0 : 1;
					break;
				case Ie$1: Math.abs(Math.floor(e.x) % 2) === 1 ? e.x = Math.ceil(e.x) - e.x : e.x -= Math.floor(e.x);
			}
			if (e.y < 0 || e.y > 1) switch (this.wrapT) {
				case Pe:
					e.y -= Math.floor(e.y);
					break;
				case Fe$1:
					e.y = e.y < 0 ? 0 : 1;
					break;
				case Ie$1: Math.abs(Math.floor(e.y) % 2) === 1 ? e.y = Math.ceil(e.y) - e.y : e.y -= Math.floor(e.y);
			}
			return this.flipY && (e.y = 1 - e.y), e;
		}
		set needsUpdate(e) {
			e === !0 && (this.version++, this.source.needsUpdate = !0);
		}
		set needsPMREMUpdate(e) {
			e === !0 && this.pmremVersion++;
		}
	};
	z$4.DEFAULT_IMAGE = null, z$4.DEFAULT_MAPPING = 300, z$4.DEFAULT_ANISOTROPY = 1;
	var B$5 = class {
		static {
			this.prototype.isVector4 = !0;
		}
		constructor(e = 0, t = 0, n = 0, r = 1) {
			this.x = e, this.y = t, this.z = n, this.w = r;
		}
		get width() {
			return this.z;
		}
		set width(e) {
			this.z = e;
		}
		get height() {
			return this.w;
		}
		set height(e) {
			this.w = e;
		}
		set(e, t, n, r) {
			return this.x = e, this.y = t, this.z = n, this.w = r, this;
		}
		setScalar(e) {
			return this.x = e, this.y = e, this.z = e, this.w = e, this;
		}
		setX(e) {
			return this.x = e, this;
		}
		setY(e) {
			return this.y = e, this;
		}
		setZ(e) {
			return this.z = e, this;
		}
		setW(e) {
			return this.w = e, this;
		}
		setComponent(e, t) {
			switch (e) {
				case 0:
					this.x = t;
					break;
				case 1:
					this.y = t;
					break;
				case 2:
					this.z = t;
					break;
				case 3:
					this.w = t;
					break;
				default: throw Error(`THREE.Vector4: index is out of range: ` + e);
			}
			return this;
		}
		getComponent(e) {
			switch (e) {
				case 0: return this.x;
				case 1: return this.y;
				case 2: return this.z;
				case 3: return this.w;
				default: throw Error(`THREE.Vector4: index is out of range: ` + e);
			}
		}
		clone() {
			return new this.constructor(this.x, this.y, this.z, this.w);
		}
		copy(e) {
			return this.x = e.x, this.y = e.y, this.z = e.z, this.w = e.w === void 0 ? 1 : e.w, this;
		}
		add(e) {
			return this.x += e.x, this.y += e.y, this.z += e.z, this.w += e.w, this;
		}
		addScalar(e) {
			return this.x += e, this.y += e, this.z += e, this.w += e, this;
		}
		addVectors(e, t) {
			return this.x = e.x + t.x, this.y = e.y + t.y, this.z = e.z + t.z, this.w = e.w + t.w, this;
		}
		addScaledVector(e, t) {
			return this.x += e.x * t, this.y += e.y * t, this.z += e.z * t, this.w += e.w * t, this;
		}
		sub(e) {
			return this.x -= e.x, this.y -= e.y, this.z -= e.z, this.w -= e.w, this;
		}
		subScalar(e) {
			return this.x -= e, this.y -= e, this.z -= e, this.w -= e, this;
		}
		subVectors(e, t) {
			return this.x = e.x - t.x, this.y = e.y - t.y, this.z = e.z - t.z, this.w = e.w - t.w, this;
		}
		multiply(e) {
			return this.x *= e.x, this.y *= e.y, this.z *= e.z, this.w *= e.w, this;
		}
		multiplyScalar(e) {
			return this.x *= e, this.y *= e, this.z *= e, this.w *= e, this;
		}
		applyMatrix4(e) {
			let t = this.x, n = this.y, r = this.z, i = this.w, a = e.elements;
			return this.x = a[0] * t + a[4] * n + a[8] * r + a[12] * i, this.y = a[1] * t + a[5] * n + a[9] * r + a[13] * i, this.z = a[2] * t + a[6] * n + a[10] * r + a[14] * i, this.w = a[3] * t + a[7] * n + a[11] * r + a[15] * i, this;
		}
		divide(e) {
			return this.x /= e.x, this.y /= e.y, this.z /= e.z, this.w /= e.w, this;
		}
		divideScalar(e) {
			return this.multiplyScalar(1 / e);
		}
		setAxisAngleFromQuaternion(e) {
			let t = I$2(e.w, -1, 1);
			this.w = 2 * Math.acos(t);
			let n = Math.sqrt(1 - t * t);
			return n < 1e-4 ? (this.x = 1, this.y = 0, this.z = 0) : (this.x = e.x / n, this.y = e.y / n, this.z = e.z / n), this;
		}
		setAxisAngleFromRotationMatrix(e) {
			let t, n, r, i, a = .01, o = .1, s = e.elements, c = s[0], l = s[4], u = s[8], d = s[1], f = s[5], p = s[9], m = s[2], h = s[6], g = s[10];
			if (Math.abs(l - d) < a && Math.abs(u - m) < a && Math.abs(p - h) < a) {
				if (Math.abs(l + d) < o && Math.abs(u + m) < o && Math.abs(p + h) < o && Math.abs(c + f + g - 3) < o) return this.set(1, 0, 0, 0), this;
				t = Math.PI;
				let e = (c + 1) / 2, s = (f + 1) / 2, _ = (g + 1) / 2, v = (l + d) / 4, y = (u + m) / 4, b = (p + h) / 4;
				return e > s && e > _ ? e < a ? (n = 0, r = .707106781, i = .707106781) : (n = Math.sqrt(e), r = v / n, i = y / n) : s > _ ? s < a ? (n = .707106781, r = 0, i = .707106781) : (r = Math.sqrt(s), n = v / r, i = b / r) : _ < a ? (n = .707106781, r = .707106781, i = 0) : (i = Math.sqrt(_), n = y / i, r = b / i), this.set(n, r, i, t), this;
			}
			let _ = Math.sqrt((h - p) * (h - p) + (u - m) * (u - m) + (d - l) * (d - l));
			return Math.abs(_) < .001 && (_ = 1), this.x = (h - p) / _, this.y = (u - m) / _, this.z = (d - l) / _, this.w = Math.acos((c + f + g - 1) / 2), this;
		}
		setFromMatrixPosition(e) {
			let t = e.elements;
			return this.x = t[12], this.y = t[13], this.z = t[14], this.w = t[15], this;
		}
		min(e) {
			return this.x = Math.min(this.x, e.x), this.y = Math.min(this.y, e.y), this.z = Math.min(this.z, e.z), this.w = Math.min(this.w, e.w), this;
		}
		max(e) {
			return this.x = Math.max(this.x, e.x), this.y = Math.max(this.y, e.y), this.z = Math.max(this.z, e.z), this.w = Math.max(this.w, e.w), this;
		}
		clamp(e, t) {
			return this.x = I$2(this.x, e.x, t.x), this.y = I$2(this.y, e.y, t.y), this.z = I$2(this.z, e.z, t.z), this.w = I$2(this.w, e.w, t.w), this;
		}
		clampScalar(e, t) {
			return this.x = I$2(this.x, e, t), this.y = I$2(this.y, e, t), this.z = I$2(this.z, e, t), this.w = I$2(this.w, e, t), this;
		}
		clampLength(e, t) {
			let n = this.length();
			return this.divideScalar(n || 1).multiplyScalar(I$2(n, e, t));
		}
		floor() {
			return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this.z = Math.floor(this.z), this.w = Math.floor(this.w), this;
		}
		ceil() {
			return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this.z = Math.ceil(this.z), this.w = Math.ceil(this.w), this;
		}
		round() {
			return this.x = Math.round(this.x), this.y = Math.round(this.y), this.z = Math.round(this.z), this.w = Math.round(this.w), this;
		}
		roundToZero() {
			return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this.z = Math.trunc(this.z), this.w = Math.trunc(this.w), this;
		}
		negate() {
			return this.x = -this.x, this.y = -this.y, this.z = -this.z, this.w = -this.w, this;
		}
		dot(e) {
			return this.x * e.x + this.y * e.y + this.z * e.z + this.w * e.w;
		}
		lengthSq() {
			return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
		}
		length() {
			return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
		}
		manhattanLength() {
			return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z) + Math.abs(this.w);
		}
		normalize() {
			return this.divideScalar(this.length() || 1);
		}
		setLength(e) {
			return this.normalize().multiplyScalar(e);
		}
		lerp(e, t) {
			return this.x += (e.x - this.x) * t, this.y += (e.y - this.y) * t, this.z += (e.z - this.z) * t, this.w += (e.w - this.w) * t, this;
		}
		lerpVectors(e, t, n) {
			return this.x = e.x + (t.x - e.x) * n, this.y = e.y + (t.y - e.y) * n, this.z = e.z + (t.z - e.z) * n, this.w = e.w + (t.w - e.w) * n, this;
		}
		equals(e) {
			return e.x === this.x && e.y === this.y && e.z === this.z && e.w === this.w;
		}
		fromArray(e, t = 0) {
			return this.x = e[t], this.y = e[t + 1], this.z = e[t + 2], this.w = e[t + 3], this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this.x, e[t + 1] = this.y, e[t + 2] = this.z, e[t + 3] = this.w, e;
		}
		fromBufferAttribute(e, t) {
			return this.x = e.getX(t), this.y = e.getY(t), this.z = e.getZ(t), this.w = e.getW(t), this;
		}
		random() {
			return this.x = Math.random(), this.y = Math.random(), this.z = Math.random(), this.w = Math.random(), this;
		}
		*[Symbol.iterator]() {
			yield this.x, yield this.y, yield this.z, yield this.w;
		}
	};
	var V$5 = class V$5 {
		static {
			this.prototype.isMatrix4 = !0;
		}
		constructor(e, t, n, r, i, a, o, s, c, l, u, d, f, p, m, h) {
			this.elements = [
				1,
				0,
				0,
				0,
				0,
				1,
				0,
				0,
				0,
				0,
				1,
				0,
				0,
				0,
				0,
				1
			], e !== void 0 && this.set(e, t, n, r, i, a, o, s, c, l, u, d, f, p, m, h);
		}
		set(e, t, n, r, i, a, o, s, c, l, u, d, f, p, m, h) {
			let g = this.elements;
			return g[0] = e, g[4] = t, g[8] = n, g[12] = r, g[1] = i, g[5] = a, g[9] = o, g[13] = s, g[2] = c, g[6] = l, g[10] = u, g[14] = d, g[3] = f, g[7] = p, g[11] = m, g[15] = h, this;
		}
		identity() {
			return this.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), this;
		}
		clone() {
			return new V$5().fromArray(this.elements);
		}
		copy(e) {
			let t = this.elements, n = e.elements;
			return t[0] = n[0], t[1] = n[1], t[2] = n[2], t[3] = n[3], t[4] = n[4], t[5] = n[5], t[6] = n[6], t[7] = n[7], t[8] = n[8], t[9] = n[9], t[10] = n[10], t[11] = n[11], t[12] = n[12], t[13] = n[13], t[14] = n[14], t[15] = n[15], this;
		}
		copyPosition(e) {
			let t = this.elements, n = e.elements;
			return t[12] = n[12], t[13] = n[13], t[14] = n[14], this;
		}
		setFromMatrix3(e) {
			let t = e.elements;
			return this.set(t[0], t[3], t[6], 0, t[1], t[4], t[7], 0, t[2], t[5], t[8], 0, 0, 0, 0, 1), this;
		}
		extractBasis(e, t, n) {
			return this.determinantAffine() === 0 ? (e.set(1, 0, 0), t.set(0, 1, 0), n.set(0, 0, 1), this) : (e.setFromMatrixColumn(this, 0), t.setFromMatrixColumn(this, 1), n.setFromMatrixColumn(this, 2), this);
		}
		makeBasis(e, t, n) {
			return this.set(e.x, t.x, n.x, 0, e.y, t.y, n.y, 0, e.z, t.z, n.z, 0, 0, 0, 0, 1), this;
		}
		extractRotation(e) {
			if (e.determinantAffine() === 0) return this.identity();
			let t = this.elements, n = e.elements, r = 1 / Ni.setFromMatrixColumn(e, 0).length(), i = 1 / Ni.setFromMatrixColumn(e, 1).length(), a = 1 / Ni.setFromMatrixColumn(e, 2).length();
			return t[0] = n[0] * r, t[1] = n[1] * r, t[2] = n[2] * r, t[3] = 0, t[4] = n[4] * i, t[5] = n[5] * i, t[6] = n[6] * i, t[7] = 0, t[8] = n[8] * a, t[9] = n[9] * a, t[10] = n[10] * a, t[11] = 0, t[12] = 0, t[13] = 0, t[14] = 0, t[15] = 1, this;
		}
		makeRotationFromEuler(e) {
			let t = this.elements, n = e.x, r = e.y, i = e.z, a = Math.cos(n), o = Math.sin(n), s = Math.cos(r), c = Math.sin(r), l = Math.cos(i), u = Math.sin(i);
			if (e.order === `XYZ`) {
				let e = a * l, n = a * u, r = o * l, i = o * u;
				t[0] = s * l, t[4] = -s * u, t[8] = c, t[1] = n + r * c, t[5] = e - i * c, t[9] = -o * s, t[2] = i - e * c, t[6] = r + n * c, t[10] = a * s;
			} else if (e.order === `YXZ`) {
				let e = s * l, n = s * u, r = c * l, i = c * u;
				t[0] = e + i * o, t[4] = r * o - n, t[8] = a * c, t[1] = a * u, t[5] = a * l, t[9] = -o, t[2] = n * o - r, t[6] = i + e * o, t[10] = a * s;
			} else if (e.order === `ZXY`) {
				let e = s * l, n = s * u, r = c * l, i = c * u;
				t[0] = e - i * o, t[4] = -a * u, t[8] = r + n * o, t[1] = n + r * o, t[5] = a * l, t[9] = i - e * o, t[2] = -a * c, t[6] = o, t[10] = a * s;
			} else if (e.order === `ZYX`) {
				let e = a * l, n = a * u, r = o * l, i = o * u;
				t[0] = s * l, t[4] = r * c - n, t[8] = e * c + i, t[1] = s * u, t[5] = i * c + e, t[9] = n * c - r, t[2] = -c, t[6] = o * s, t[10] = a * s;
			} else if (e.order === `YZX`) {
				let e = a * s, n = a * c, r = o * s, i = o * c;
				t[0] = s * l, t[4] = i - e * u, t[8] = r * u + n, t[1] = u, t[5] = a * l, t[9] = -o * l, t[2] = -c * l, t[6] = n * u + r, t[10] = e - i * u;
			} else if (e.order === `XZY`) {
				let e = a * s, n = a * c, r = o * s, i = o * c;
				t[0] = s * l, t[4] = -u, t[8] = c * l, t[1] = e * u + i, t[5] = a * l, t[9] = n * u - r, t[2] = r * u - n, t[6] = o * l, t[10] = i * u + e;
			}
			return t[3] = 0, t[7] = 0, t[11] = 0, t[12] = 0, t[13] = 0, t[14] = 0, t[15] = 1, this;
		}
		makeRotationFromQuaternion(e) {
			return this.compose(Fi, e, Ii);
		}
		lookAt(e, t, n) {
			let r = this.elements;
			return zi.subVectors(e, t), zi.lengthSq() === 0 && (zi.z = 1), zi.normalize(), Li.crossVectors(n, zi), Li.lengthSq() === 0 && (Math.abs(n.z) === 1 ? zi.x += 1e-4 : zi.z += 1e-4, zi.normalize(), Li.crossVectors(n, zi)), Li.normalize(), Ri.crossVectors(zi, Li), r[0] = Li.x, r[4] = Ri.x, r[8] = zi.x, r[1] = Li.y, r[5] = Ri.y, r[9] = zi.y, r[2] = Li.z, r[6] = Ri.z, r[10] = zi.z, this;
		}
		multiply(e) {
			return this.multiplyMatrices(this, e);
		}
		premultiply(e) {
			return this.multiplyMatrices(e, this);
		}
		multiplyMatrices(e, t) {
			let n = e.elements, r = t.elements, i = this.elements, a = n[0], o = n[4], s = n[8], c = n[12], l = n[1], u = n[5], d = n[9], f = n[13], p = n[2], m = n[6], h = n[10], g = n[14], _ = n[3], v = n[7], y = n[11], b = n[15], x = r[0], S = r[4], C = r[8], w = r[12], T = r[1], E = r[5], D = r[9], O = r[13], k = r[2], A = r[6], j = r[10], ee = r[14], M = r[3], te = r[7], ne = r[11], re = r[15];
			return i[0] = a * x + o * T + s * k + c * M, i[4] = a * S + o * E + s * A + c * te, i[8] = a * C + o * D + s * j + c * ne, i[12] = a * w + o * O + s * ee + c * re, i[1] = l * x + u * T + d * k + f * M, i[5] = l * S + u * E + d * A + f * te, i[9] = l * C + u * D + d * j + f * ne, i[13] = l * w + u * O + d * ee + f * re, i[2] = p * x + m * T + h * k + g * M, i[6] = p * S + m * E + h * A + g * te, i[10] = p * C + m * D + h * j + g * ne, i[14] = p * w + m * O + h * ee + g * re, i[3] = _ * x + v * T + y * k + b * M, i[7] = _ * S + v * E + y * A + b * te, i[11] = _ * C + v * D + y * j + b * ne, i[15] = _ * w + v * O + y * ee + b * re, this;
		}
		multiplyScalar(e) {
			let t = this.elements;
			return t[0] *= e, t[4] *= e, t[8] *= e, t[12] *= e, t[1] *= e, t[5] *= e, t[9] *= e, t[13] *= e, t[2] *= e, t[6] *= e, t[10] *= e, t[14] *= e, t[3] *= e, t[7] *= e, t[11] *= e, t[15] *= e, this;
		}
		determinant() {
			let e = this.elements, t = e[0], n = e[4], r = e[8], i = e[12], a = e[1], o = e[5], s = e[9], c = e[13], l = e[2], u = e[6], d = e[10], f = e[14], p = e[3], m = e[7], h = e[11], g = e[15], _ = s * f - c * d, v = o * f - c * u, y = o * d - s * u, b = a * f - c * l, x = a * d - s * l, S = a * u - o * l;
			return t * (m * _ - h * v + g * y) - n * (p * _ - h * b + g * x) + r * (p * v - m * b + g * S) - i * (p * y - m * x + h * S);
		}
		determinantAffine() {
			let e = this.elements, t = e[0], n = e[4], r = e[8], i = e[1], a = e[5], o = e[9], s = e[2], c = e[6], l = e[10];
			return t * (a * l - o * c) - n * (i * l - o * s) + r * (i * c - a * s);
		}
		transpose() {
			let e = this.elements, t;
			return t = e[1], e[1] = e[4], e[4] = t, t = e[2], e[2] = e[8], e[8] = t, t = e[6], e[6] = e[9], e[9] = t, t = e[3], e[3] = e[12], e[12] = t, t = e[7], e[7] = e[13], e[13] = t, t = e[11], e[11] = e[14], e[14] = t, this;
		}
		setPosition(e, t, n) {
			let r = this.elements;
			return e.isVector3 ? (r[12] = e.x, r[13] = e.y, r[14] = e.z) : (r[12] = e, r[13] = t, r[14] = n), this;
		}
		invert() {
			let e = this.elements, t = e[0], n = e[1], r = e[2], i = e[3], a = e[4], o = e[5], s = e[6], c = e[7], l = e[8], u = e[9], d = e[10], f = e[11], p = e[12], m = e[13], h = e[14], g = e[15], _ = t * o - n * a, v = t * s - r * a, y = t * c - i * a, b = n * s - r * o, x = n * c - i * o, S = r * c - i * s, C = l * m - u * p, w = l * h - d * p, T = l * g - f * p, E = u * h - d * m, D = u * g - f * m, O = d * g - f * h, k = _ * O - v * D + y * E + b * T - x * w + S * C;
			if (k === 0) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
			let A = 1 / k;
			return e[0] = (o * O - s * D + c * E) * A, e[1] = (r * D - n * O - i * E) * A, e[2] = (m * S - h * x + g * b) * A, e[3] = (d * x - u * S - f * b) * A, e[4] = (s * T - a * O - c * w) * A, e[5] = (t * O - r * T + i * w) * A, e[6] = (h * y - p * S - g * v) * A, e[7] = (l * S - d * y + f * v) * A, e[8] = (a * D - o * T + c * C) * A, e[9] = (n * T - t * D - i * C) * A, e[10] = (p * x - m * y + g * _) * A, e[11] = (u * y - l * x - f * _) * A, e[12] = (o * w - a * E - s * C) * A, e[13] = (t * E - n * w + r * C) * A, e[14] = (m * v - p * b - h * _) * A, e[15] = (l * b - u * v + d * _) * A, this;
		}
		scale(e) {
			let t = this.elements, n = e.x, r = e.y, i = e.z;
			return t[0] *= n, t[4] *= r, t[8] *= i, t[1] *= n, t[5] *= r, t[9] *= i, t[2] *= n, t[6] *= r, t[10] *= i, t[3] *= n, t[7] *= r, t[11] *= i, this;
		}
		getMaxScaleOnAxis() {
			let e = this.elements, t = e[0] * e[0] + e[1] * e[1] + e[2] * e[2], n = e[4] * e[4] + e[5] * e[5] + e[6] * e[6], r = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
			return Math.sqrt(Math.max(t, n, r));
		}
		makeTranslation(e, t, n) {
			return e.isVector3 ? this.set(1, 0, 0, e.x, 0, 1, 0, e.y, 0, 0, 1, e.z, 0, 0, 0, 1) : this.set(1, 0, 0, e, 0, 1, 0, t, 0, 0, 1, n, 0, 0, 0, 1), this;
		}
		makeRotationX(e) {
			let t = Math.cos(e), n = Math.sin(e);
			return this.set(1, 0, 0, 0, 0, t, -n, 0, 0, n, t, 0, 0, 0, 0, 1), this;
		}
		makeRotationY(e) {
			let t = Math.cos(e), n = Math.sin(e);
			return this.set(t, 0, n, 0, 0, 1, 0, 0, -n, 0, t, 0, 0, 0, 0, 1), this;
		}
		makeRotationZ(e) {
			let t = Math.cos(e), n = Math.sin(e);
			return this.set(t, -n, 0, 0, n, t, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), this;
		}
		makeRotationAxis(e, t) {
			let n = Math.cos(t), r = Math.sin(t), i = 1 - n, a = e.x, o = e.y, s = e.z, c = i * a, l = i * o;
			return this.set(c * a + n, c * o - r * s, c * s + r * o, 0, c * o + r * s, l * o + n, l * s - r * a, 0, c * s - r * o, l * s + r * a, i * s * s + n, 0, 0, 0, 0, 1), this;
		}
		makeScale(e, t, n) {
			return this.set(e, 0, 0, 0, 0, t, 0, 0, 0, 0, n, 0, 0, 0, 0, 1), this;
		}
		makeShear(e, t, n, r, i, a) {
			return this.set(1, n, i, 0, e, 1, a, 0, t, r, 1, 0, 0, 0, 0, 1), this;
		}
		compose(e, t, n) {
			let r = this.elements, i = t._x, a = t._y, o = t._z, s = t._w, c = i + i, l = a + a, u = o + o, d = i * c, f = i * l, p = i * u, m = a * l, h = a * u, g = o * u, _ = s * c, v = s * l, y = s * u, b = n.x, x = n.y, S = n.z;
			return r[0] = (1 - (m + g)) * b, r[1] = (f + y) * b, r[2] = (p - v) * b, r[3] = 0, r[4] = (f - y) * x, r[5] = (1 - (d + g)) * x, r[6] = (h + _) * x, r[7] = 0, r[8] = (p + v) * S, r[9] = (h - _) * S, r[10] = (1 - (d + m)) * S, r[11] = 0, r[12] = e.x, r[13] = e.y, r[14] = e.z, r[15] = 1, this;
		}
		decompose(e, t, n) {
			let r = this.elements;
			e.x = r[12], e.y = r[13], e.z = r[14];
			let i = this.determinantAffine();
			if (i === 0) return n.set(1, 1, 1), t.identity(), this;
			let a = Ni.set(r[0], r[1], r[2]).length(), o = Ni.set(r[4], r[5], r[6]).length(), s = Ni.set(r[8], r[9], r[10]).length();
			i < 0 && (a = -a), Pi.copy(this);
			let c = 1 / a, l = 1 / o, u = 1 / s;
			return Pi.elements[0] *= c, Pi.elements[1] *= c, Pi.elements[2] *= c, Pi.elements[4] *= l, Pi.elements[5] *= l, Pi.elements[6] *= l, Pi.elements[8] *= u, Pi.elements[9] *= u, Pi.elements[10] *= u, t.setFromRotationMatrix(Pi), n.x = a, n.y = o, n.z = s, this;
		}
		makePerspective(e, t, n, r, i, a, o = ur, s = !1) {
			let c = this.elements, l = 2 * i / (t - e), u = 2 * i / (n - r), d = (t + e) / (t - e), f = (n + r) / (n - r), p, m;
			if (s) p = i / (a - i), m = a * i / (a - i);
			else if (o === 2e3) p = -(a + i) / (a - i), m = -2 * a * i / (a - i);
			else if (o === 2001) p = -a / (a - i), m = -a * i / (a - i);
			else throw Error(`THREE.Matrix4.makePerspective(): Invalid coordinate system: ` + o);
			return c[0] = l, c[4] = 0, c[8] = d, c[12] = 0, c[1] = 0, c[5] = u, c[9] = f, c[13] = 0, c[2] = 0, c[6] = 0, c[10] = p, c[14] = m, c[3] = 0, c[7] = 0, c[11] = -1, c[15] = 0, this;
		}
		makeOrthographic(e, t, n, r, i, a, o = ur, s = !1) {
			let c = this.elements, l = 2 / (t - e), u = 2 / (n - r), d = -(t + e) / (t - e), f = -(n + r) / (n - r), p, m;
			if (s) p = 1 / (a - i), m = a / (a - i);
			else if (o === 2e3) p = -2 / (a - i), m = -(a + i) / (a - i);
			else if (o === 2001) p = -1 / (a - i), m = -i / (a - i);
			else throw Error(`THREE.Matrix4.makeOrthographic(): Invalid coordinate system: ` + o);
			return c[0] = l, c[4] = 0, c[8] = 0, c[12] = d, c[1] = 0, c[5] = u, c[9] = 0, c[13] = f, c[2] = 0, c[6] = 0, c[10] = p, c[14] = m, c[3] = 0, c[7] = 0, c[11] = 0, c[15] = 1, this;
		}
		equals(e) {
			let t = this.elements, n = e.elements;
			for (let e = 0; e < 16; e++) if (t[e] !== n[e]) return !1;
			return !0;
		}
		fromArray(e, t = 0) {
			for (let n = 0; n < 16; n++) this.elements[n] = e[n + t];
			return this;
		}
		toArray(e = [], t = 0) {
			let n = this.elements;
			return e[t] = n[0], e[t + 1] = n[1], e[t + 2] = n[2], e[t + 3] = n[3], e[t + 4] = n[4], e[t + 5] = n[5], e[t + 6] = n[6], e[t + 7] = n[7], e[t + 8] = n[8], e[t + 9] = n[9], e[t + 10] = n[10], e[t + 11] = n[11], e[t + 12] = n[12], e[t + 13] = n[13], e[t + 14] = n[14], e[t + 15] = n[15], e;
		}
	};
	var Ni = new R$3();
	var Pi = new V$5();
	var Fi = new R$3(0, 0, 0);
	var Ii = new R$3(1, 1, 1);
	var Li = new R$3();
	var Ri = new R$3();
	var zi = new R$3();
	var Bi = new V$5();
	var Vi = new ci();
	var Hi = class Hi {
		constructor(e = 0, t = 0, n = 0, r = Hi.DEFAULT_ORDER) {
			this.isEuler = !0, this._x = e, this._y = t, this._z = n, this._order = r;
		}
		get x() {
			return this._x;
		}
		set x(e) {
			this._x = e, this._onChangeCallback();
		}
		get y() {
			return this._y;
		}
		set y(e) {
			this._y = e, this._onChangeCallback();
		}
		get z() {
			return this._z;
		}
		set z(e) {
			this._z = e, this._onChangeCallback();
		}
		get order() {
			return this._order;
		}
		set order(e) {
			this._order = e, this._onChangeCallback();
		}
		set(e, t, n, r = this._order) {
			return this._x = e, this._y = t, this._z = n, this._order = r, this._onChangeCallback(), this;
		}
		clone() {
			return new this.constructor(this._x, this._y, this._z, this._order);
		}
		copy(e) {
			return this._x = e._x, this._y = e._y, this._z = e._z, this._order = e._order, this._onChangeCallback(), this;
		}
		setFromRotationMatrix(e, t = this._order, n = !0) {
			let r = e.elements, i = r[0], a = r[4], o = r[8], s = r[1], c = r[5], l = r[9], u = r[2], d = r[6], f = r[10];
			switch (t) {
				case `XYZ`:
					this._y = Math.asin(I$2(o, -1, 1)), Math.abs(o) < .9999999 ? (this._x = Math.atan2(-l, f), this._z = Math.atan2(-a, i)) : (this._x = Math.atan2(d, c), this._z = 0);
					break;
				case `YXZ`:
					this._x = Math.asin(-I$2(l, -1, 1)), Math.abs(l) < .9999999 ? (this._y = Math.atan2(o, f), this._z = Math.atan2(s, c)) : (this._y = Math.atan2(-u, i), this._z = 0);
					break;
				case `ZXY`:
					this._x = Math.asin(I$2(d, -1, 1)), Math.abs(d) < .9999999 ? (this._y = Math.atan2(-u, f), this._z = Math.atan2(-a, c)) : (this._y = 0, this._z = Math.atan2(s, i));
					break;
				case `ZYX`:
					this._y = Math.asin(-I$2(u, -1, 1)), Math.abs(u) < .9999999 ? (this._x = Math.atan2(d, f), this._z = Math.atan2(s, i)) : (this._x = 0, this._z = Math.atan2(-a, c));
					break;
				case `YZX`:
					this._z = Math.asin(I$2(s, -1, 1)), Math.abs(s) < .9999999 ? (this._x = Math.atan2(-l, c), this._y = Math.atan2(-u, i)) : (this._x = 0, this._y = Math.atan2(o, f));
					break;
				case `XZY`:
					this._z = Math.asin(-I$2(a, -1, 1)), Math.abs(a) < .9999999 ? (this._x = Math.atan2(d, c), this._y = Math.atan2(o, i)) : (this._x = Math.atan2(-l, f), this._y = 0);
					break;
				default: N$2(`Euler: .setFromRotationMatrix() encountered an unknown order: ` + t);
			}
			return this._order = t, n === !0 && this._onChangeCallback(), this;
		}
		setFromQuaternion(e, t, n) {
			return Bi.makeRotationFromQuaternion(e), this.setFromRotationMatrix(Bi, t, n);
		}
		setFromVector3(e, t = this._order) {
			return this.set(e.x, e.y, e.z, t);
		}
		reorder(e) {
			return Vi.setFromEuler(this), this.setFromQuaternion(Vi, e);
		}
		equals(e) {
			return e._x === this._x && e._y === this._y && e._z === this._z && e._order === this._order;
		}
		fromArray(e) {
			return this._x = e[0], this._y = e[1], this._z = e[2], e[3] !== void 0 && (this._order = e[3]), this._onChangeCallback(), this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this._x, e[t + 1] = this._y, e[t + 2] = this._z, e[t + 3] = this._order, e;
		}
		_onChange(e) {
			return this._onChangeCallback = e, this;
		}
		_onChangeCallback() {}
		*[Symbol.iterator]() {
			yield this._x, yield this._y, yield this._z, yield this._order;
		}
	};
	Hi.DEFAULT_ORDER = `XYZ`;
	var Ui = class {
		constructor() {
			this.mask = 1;
		}
		set(e) {
			this.mask = 1 << e >>> 0;
		}
		enable(e) {
			this.mask |= 1 << e;
		}
		enableAll() {
			this.mask = -1;
		}
		toggle(e) {
			this.mask ^= 1 << e;
		}
		disable(e) {
			this.mask &= ~(1 << e);
		}
		disableAll() {
			this.mask = 0;
		}
		test(e) {
			return (this.mask & e.mask) !== 0;
		}
		isEnabled(e) {
			return !!(this.mask & 1 << e);
		}
	};
	var Wi = 0;
	var Gi = new R$3();
	var Ki = new ci();
	var qi = new V$5();
	var Ji = new R$3();
	var Yi = new R$3();
	var Xi = new R$3();
	var Zi = new ci();
	var Qi = new R$3(1, 0, 0);
	var $i = new R$3(0, 1, 0);
	var ea = new R$3(0, 0, 1);
	var ta = { type: `added` };
	var na = { type: `removed` };
	var ra = {
		type: `childadded`,
		child: null
	};
	var ia = {
		type: `childremoved`,
		child: null
	};
	var aa = !0;
	var oa = !0;
	var H$4 = class H$4 extends Fr {
		constructor() {
			super(), this.isObject3D = !0, Object.defineProperty(this, "id", { value: Wi++ }), this.uuid = zr(), this.name = ``, this.type = `Object3D`, this.parent = null, this.children = [], this.up = H$4.DEFAULT_UP.clone();
			let e = new R$3(), t = new Hi(), n = new ci(), r = new R$3(1, 1, 1);
			function i() {
				n.setFromEuler(t, !1);
			}
			function a() {
				t.setFromQuaternion(n, void 0, !1);
			}
			t._onChange(i), n._onChange(a), Object.defineProperties(this, {
				position: {
					configurable: !0,
					enumerable: !0,
					value: e
				},
				rotation: {
					configurable: !0,
					enumerable: !0,
					value: t
				},
				quaternion: {
					configurable: !0,
					enumerable: !0,
					value: n
				},
				scale: {
					configurable: !0,
					enumerable: !0,
					value: r
				},
				modelViewMatrix: { value: new V$5() },
				normalMatrix: { value: new di() }
			}), this.matrix = new V$5(), this.matrixWorld = new V$5(), this.matrixAutoUpdate = aa, this.matrixWorldAutoUpdate = oa, this.matrixWorldNeedsUpdate = !1, this.layers = new Ui(), this.visible = !0, this.castShadow = !1, this.receiveShadow = !1, this.frustumCulled = !0, this.renderOrder = 0, this.animations = [], this.customDepthMaterial = void 0, this.customDistanceMaterial = void 0, this.static = !1, this.userData = {}, this.pivot = null;
		}
		onBeforeShadow() {}
		onAfterShadow() {}
		onBeforeRender() {}
		onAfterRender() {}
		applyMatrix4(e) {
			this.matrixAutoUpdate && this.updateMatrix(), this.matrix.premultiply(e), this.matrix.decompose(this.position, this.quaternion, this.scale), this.pivot !== null && this.position.copy(this.pivot).applyMatrix4(this.matrix).sub(this.pivot);
		}
		applyQuaternion(e) {
			return this.quaternion.premultiply(e), this;
		}
		setRotationFromAxisAngle(e, t) {
			this.quaternion.setFromAxisAngle(e, t);
		}
		setRotationFromEuler(e) {
			this.quaternion.setFromEuler(e, !0);
		}
		setRotationFromMatrix(e) {
			this.quaternion.setFromRotationMatrix(e);
		}
		setRotationFromQuaternion(e) {
			this.quaternion.copy(e);
		}
		rotateOnAxis(e, t) {
			return Ki.setFromAxisAngle(e, t), this.quaternion.multiply(Ki), this;
		}
		rotateOnWorldAxis(e, t) {
			return Ki.setFromAxisAngle(e, t), this.quaternion.premultiply(Ki), this;
		}
		rotateX(e) {
			return this.rotateOnAxis(Qi, e);
		}
		rotateY(e) {
			return this.rotateOnAxis($i, e);
		}
		rotateZ(e) {
			return this.rotateOnAxis(ea, e);
		}
		translateOnAxis(e, t) {
			return Gi.copy(e).applyQuaternion(this.quaternion), this.position.add(Gi.multiplyScalar(t)), this;
		}
		translateX(e) {
			return this.translateOnAxis(Qi, e);
		}
		translateY(e) {
			return this.translateOnAxis($i, e);
		}
		translateZ(e) {
			return this.translateOnAxis(ea, e);
		}
		localToWorld(e) {
			return this.updateWorldMatrix(!0, !1), e.applyMatrix4(this.matrixWorld);
		}
		worldToLocal(e) {
			return this.updateWorldMatrix(!0, !1), e.applyMatrix4(qi.copy(this.matrixWorld).invert());
		}
		lookAt(e, t, n) {
			e.isVector3 ? Ji.copy(e) : Ji.set(e, t, n);
			let r = this.parent;
			this.updateWorldMatrix(!0, !1), Yi.setFromMatrixPosition(this.matrixWorld), this.isCamera || this.isLight ? qi.lookAt(Yi, Ji, this.up) : qi.lookAt(Ji, Yi, this.up), this.quaternion.setFromRotationMatrix(qi), r && (qi.extractRotation(r.matrixWorld), Ki.setFromRotationMatrix(qi), this.quaternion.premultiply(Ki.invert()));
		}
		add(e) {
			if (arguments.length > 1) {
				for (let e = 0; e < arguments.length; e++) this.add(arguments[e]);
				return this;
			}
			return e === this ? (P$2(`Object3D.add: object can't be added as a child of itself.`, e), this) : (e && e.isObject3D ? (e.removeFromParent(), e.parent = this, this.children.push(e), e.dispatchEvent(ta), ra.child = e, this.dispatchEvent(ra), ra.child = null) : P$2(`Object3D.add: object not an instance of THREE.Object3D.`, e), this);
		}
		remove(e) {
			if (arguments.length > 1) {
				for (let e = 0; e < arguments.length; e++) this.remove(arguments[e]);
				return this;
			}
			let t = this.children.indexOf(e);
			return t !== -1 && (e.parent = null, this.children.splice(t, 1), e.dispatchEvent(na), ia.child = e, this.dispatchEvent(ia), ia.child = null), this;
		}
		removeFromParent() {
			let e = this.parent;
			return e !== null && e.remove(this), this;
		}
		clear() {
			return this.remove(...this.children);
		}
		attach(e) {
			return this.updateWorldMatrix(!0, !1), qi.copy(this.matrixWorld).invert(), e.parent !== null && (e.parent.updateWorldMatrix(!0, !1), qi.multiply(e.parent.matrixWorld)), e.applyMatrix4(qi), e.removeFromParent(), e.parent = this, this.children.push(e), e.updateWorldMatrix(!1, !0), e.dispatchEvent(ta), ra.child = e, this.dispatchEvent(ra), ra.child = null, this;
		}
		getObjectById(e) {
			return this.getObjectByProperty(`id`, e);
		}
		getObjectByName(e) {
			return this.getObjectByProperty(`name`, e);
		}
		getObjectByProperty(e, t) {
			if (this[e] === t) return this;
			for (let n = 0, r = this.children.length; n < r; n++) {
				let r = this.children[n].getObjectByProperty(e, t);
				if (r !== void 0) return r;
			}
		}
		getObjectsByProperty(e, t, n = []) {
			this[e] === t && n.push(this);
			let r = this.children;
			for (let i = 0, a = r.length; i < a; i++) r[i].getObjectsByProperty(e, t, n);
			return n;
		}
		getWorldPosition(e) {
			return this.updateWorldMatrix(!0, !1), e.setFromMatrixPosition(this.matrixWorld);
		}
		getWorldQuaternion(e) {
			return this.updateWorldMatrix(!0, !1), this.matrixWorld.decompose(Yi, e, Xi), e;
		}
		getWorldScale(e) {
			return this.updateWorldMatrix(!0, !1), this.matrixWorld.decompose(Yi, Zi, e), e;
		}
		getWorldDirection(e) {
			this.updateWorldMatrix(!0, !1);
			let t = this.matrixWorld.elements;
			return e.set(t[8], t[9], t[10]).normalize();
		}
		raycast() {}
		intersectsFrustum() {
			return !0;
		}
		traverse(e) {
			e(this);
			let t = this.children;
			for (let n = 0, r = t.length; n < r; n++) t[n].traverse(e);
		}
		traverseVisible(e) {
			if (this.visible === !1) return;
			e(this);
			let t = this.children;
			for (let n = 0, r = t.length; n < r; n++) t[n].traverseVisible(e);
		}
		traverseAncestors(e) {
			let t = this.parent;
			t !== null && (e(t), t.traverseAncestors(e));
		}
		updateMatrix() {
			this.matrix.compose(this.position, this.quaternion, this.scale);
			let e = this.pivot;
			if (e !== null) {
				let t = e.x, n = e.y, r = e.z, i = this.matrix.elements;
				i[12] += t - i[0] * t - i[4] * n - i[8] * r, i[13] += n - i[1] * t - i[5] * n - i[9] * r, i[14] += r - i[2] * t - i[6] * n - i[10] * r;
			}
			this.matrixWorldNeedsUpdate = !0;
		}
		updateMatrixWorld(e) {
			this.matrixAutoUpdate && this.updateMatrix(), (this.matrixWorldNeedsUpdate || e) && (this.matrixWorldAutoUpdate === !0 && (this.parent === null ? this.matrixWorld.copy(this.matrix) : this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix)), this.matrixWorldNeedsUpdate = !1, e = !0);
			let t = this.children;
			for (let n = 0, r = t.length; n < r; n++) t[n].updateMatrixWorld(e);
		}
		updateWorldMatrix(e, t, n = !1) {
			let r = this.parent;
			if (e === !0 && r !== null && r.updateWorldMatrix(!0, !1) === !0 && (n = !0), this.matrixAutoUpdate && this.updateMatrix(), (this.matrixWorldNeedsUpdate || n) && (this.matrixWorldAutoUpdate === !0 && (this.parent === null ? this.matrixWorld.copy(this.matrix) : this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix)), this.matrixWorldNeedsUpdate = !1, n = !0), t === !0) {
				let e = this.children;
				for (let t = 0, r = e.length; t < r; t++) e[t].updateWorldMatrix(!1, !0, n);
			}
			return n;
		}
		toJSON(e) {
			let t = e === void 0 || typeof e == `string`, n = {};
			t && (e = {
				geometries: {},
				materials: {},
				textures: {},
				images: {},
				shapes: {},
				skeletons: {},
				animations: {},
				nodes: {}
			}, n.metadata = {
				version: 4.7,
				type: `Object`,
				generator: `Object3D.toJSON`
			});
			let r = {};
			r.uuid = this.uuid, r.type = this.type, r.name = this.name, r.castShadow = this.castShadow, r.receiveShadow = this.receiveShadow, r.visible = this.visible, r.frustumCulled = this.frustumCulled, r.renderOrder = this.renderOrder, r.static = this.static, r.matrixAutoUpdate = this.matrixAutoUpdate, r.matrixWorldAutoUpdate = this.matrixWorldAutoUpdate, Object.keys(this.userData).length > 0 && (r.userData = this.userData), r.layers = this.layers.mask, r.matrix = this.matrix.toArray(), r.up = this.up.toArray(), this.pivot !== null && (r.pivot = this.pivot.toArray()), this.morphTargetDictionary !== void 0 && (r.morphTargetDictionary = Object.assign({}, this.morphTargetDictionary)), this.morphTargetInfluences !== void 0 && (r.morphTargetInfluences = this.morphTargetInfluences.slice()), this.isMesh && (r.count = this.count), this.isInstancedMesh && (r.type = `InstancedMesh`, r.instanceMatrix = this.instanceMatrix.toJSON(), this.instanceColor !== null && (r.instanceColor = this.instanceColor.toJSON()), this.morphTexture !== null && (r.morphTexture = this.morphTexture.toJSON(e))), this.isBatchedMesh && (r.type = `BatchedMesh`, r.perObjectFrustumCulled = this.perObjectFrustumCulled, r.sortObjects = this.sortObjects, r.drawRanges = this._drawRanges, r.reservedRanges = this._reservedRanges, r.geometryInfo = this._geometryInfo.map((e) => ({
				...e,
				boundingBox: e.boundingBox ? e.boundingBox.toJSON() : void 0,
				boundingSphere: e.boundingSphere ? e.boundingSphere.toJSON() : void 0
			})), r.instanceInfo = this._instanceInfo.map((e) => ({ ...e })), r.availableInstanceIds = this._availableInstanceIds.slice(), r.availableGeometryIds = this._availableGeometryIds.slice(), r.nextIndexStart = this._nextIndexStart, r.nextVertexStart = this._nextVertexStart, r.geometryCount = this._geometryCount, r.maxInstanceCount = this._maxInstanceCount, r.maxVertexCount = this._maxVertexCount, r.maxIndexCount = this._maxIndexCount, r.geometryInitialized = this._geometryInitialized, r.matricesTexture = this._matricesTexture.toJSON(e), r.indirectTexture = this._indirectTexture.toJSON(e), this._colorsTexture !== null && (r.colorsTexture = this._colorsTexture.toJSON(e)), this.boundingSphere !== null && (r.boundingSphere = this.boundingSphere.toJSON()), this.boundingBox !== null && (r.boundingBox = this.boundingBox.toJSON()));
			function i(t, n) {
				return t[n.uuid] === void 0 && (t[n.uuid] = n.toJSON(e)), n.uuid;
			}
			if (this.isScene) this.background && (this.background.isColor ? r.background = this.background.toJSON() : this.background.isTexture && (r.background = this.background.toJSON(e).uuid)), this.environment && this.environment.isTexture && this.environment.isRenderTargetTexture !== !0 && (r.environment = this.environment.toJSON(e).uuid);
			else if (this.isMesh || this.isLine || this.isPoints) {
				r.geometry = i(e.geometries, this.geometry);
				let t = this.geometry.parameters;
				if (t !== void 0 && t.shapes !== void 0) {
					let n = t.shapes;
					if (Array.isArray(n)) for (let t = 0, r = n.length; t < r; t++) {
						let r = n[t];
						i(e.shapes, r);
					}
					else i(e.shapes, n);
				}
			}
			if (this.isSkinnedMesh && (r.bindMode = this.bindMode, r.bindMatrix = this.bindMatrix.toArray(), this.skeleton !== void 0 && (i(e.skeletons, this.skeleton), r.skeleton = this.skeleton.uuid)), this.material !== void 0) {
				if (Array.isArray(this.material)) {
					let t = [];
					for (let n = 0, r = this.material.length; n < r; n++) t.push(i(e.materials, this.material[n]));
					r.material = t;
				} else r.material = i(e.materials, this.material);
			}
			if (this.children.length > 0) {
				r.children = [];
				for (let t = 0; t < this.children.length; t++) r.children.push(this.children[t].toJSON(e).object);
			}
			if (this.animations.length > 0) {
				r.animations = [];
				for (let t = 0; t < this.animations.length; t++) {
					let n = this.animations[t];
					r.animations.push(i(e.animations, n));
				}
			}
			if (t) {
				let t = a(e.geometries), r = a(e.materials), i = a(e.textures), o = a(e.images), s = a(e.shapes), c = a(e.skeletons), l = a(e.animations), u = a(e.nodes);
				t.length > 0 && (n.geometries = t), r.length > 0 && (n.materials = r), i.length > 0 && (n.textures = i), o.length > 0 && (n.images = o), s.length > 0 && (n.shapes = s), c.length > 0 && (n.skeletons = c), l.length > 0 && (n.animations = l), u.length > 0 && (n.nodes = u);
			}
			return n.object = r, n;
			function a(e) {
				let t = [];
				for (let n in e) {
					let r = e[n];
					delete r.metadata, t.push(r);
				}
				return t;
			}
		}
		clone(e) {
			return new this.constructor().copy(this, e);
		}
		copy(e, t = !0) {
			if (this.name = e.name, this.up.copy(e.up), this.position.copy(e.position), this.rotation.order = e.rotation.order, this.quaternion.copy(e.quaternion), this.scale.copy(e.scale), this.pivot = e.pivot === null ? null : e.pivot.clone(), this.matrix.copy(e.matrix), this.matrixWorld.copy(e.matrixWorld), this.matrixAutoUpdate = e.matrixAutoUpdate, this.matrixWorldAutoUpdate = e.matrixWorldAutoUpdate, this.matrixWorldNeedsUpdate = e.matrixWorldNeedsUpdate, this.layers.mask = e.layers.mask, this.visible = e.visible, this.castShadow = e.castShadow, this.receiveShadow = e.receiveShadow, this.frustumCulled = e.frustumCulled, this.renderOrder = e.renderOrder, this.static = e.static, this.animations = e.animations.slice(), this.userData = JSON.parse(JSON.stringify(e.userData)), t === !0) for (let t = 0; t < e.children.length; t++) {
				let n = e.children[t];
				this.add(n.clone());
			}
			return this;
		}
		dispose() {
			this.dispatchEvent({ type: `dispose` });
		}
		static get DEFAULT_MATRIX_AUTO_UPDATE() {
			return jr(`Object3D: "DEFAULT_MATRIX_AUTO_UPDATE" has been deprecated. Set "matrixAutoUpdate" per object instead.`), aa;
		}
		static set DEFAULT_MATRIX_AUTO_UPDATE(e) {
			jr(`Object3D: "DEFAULT_MATRIX_AUTO_UPDATE" has been deprecated. Set "matrixAutoUpdate" per object instead.`), aa = e;
		}
		static get DEFAULT_MATRIX_WORLD_AUTO_UPDATE() {
			return jr(`Object3D: "DEFAULT_MATRIX_WORLD_AUTO_UPDATE" has been deprecated. Set "matrixWorldAutoUpdate" per object instead.`), oa;
		}
		static set DEFAULT_MATRIX_WORLD_AUTO_UPDATE(e) {
			jr(`Object3D: "DEFAULT_MATRIX_WORLD_AUTO_UPDATE" has been deprecated. Set "matrixWorldAutoUpdate" per object instead.`), oa = e;
		}
	};
	H$4.DEFAULT_UP = new R$3(0, 1, 0);
	var sa = class extends H$4 {
		constructor() {
			super(), this.isGroup = !0, this.type = `Group`;
		}
	};
	var ua = {
		aliceblue: 15792383,
		antiquewhite: 16444375,
		aqua: 65535,
		aquamarine: 8388564,
		azure: 15794175,
		beige: 16119260,
		bisque: 16770244,
		black: 0,
		blanchedalmond: 16772045,
		blue: 255,
		blueviolet: 9055202,
		brown: 10824234,
		burlywood: 14596231,
		cadetblue: 6266528,
		chartreuse: 8388352,
		chocolate: 13789470,
		coral: 16744272,
		cornflowerblue: 6591981,
		cornsilk: 16775388,
		crimson: 14423100,
		cyan: 65535,
		darkblue: 139,
		darkcyan: 35723,
		darkgoldenrod: 12092939,
		darkgray: 11119017,
		darkgreen: 25600,
		darkgrey: 11119017,
		darkkhaki: 12433259,
		darkmagenta: 9109643,
		darkolivegreen: 5597999,
		darkorange: 16747520,
		darkorchid: 10040012,
		darkred: 9109504,
		darksalmon: 15308410,
		darkseagreen: 9419919,
		darkslateblue: 4734347,
		darkslategray: 3100495,
		darkslategrey: 3100495,
		darkturquoise: 52945,
		darkviolet: 9699539,
		deeppink: 16716947,
		deepskyblue: 49151,
		dimgray: 6908265,
		dimgrey: 6908265,
		dodgerblue: 2003199,
		firebrick: 11674146,
		floralwhite: 16775920,
		forestgreen: 2263842,
		fuchsia: 16711935,
		gainsboro: 14474460,
		ghostwhite: 16316671,
		gold: 16766720,
		goldenrod: 14329120,
		gray: 8421504,
		green: 32768,
		greenyellow: 11403055,
		grey: 8421504,
		honeydew: 15794160,
		hotpink: 16738740,
		indianred: 13458524,
		indigo: 4915330,
		ivory: 16777200,
		khaki: 15787660,
		lavender: 15132410,
		lavenderblush: 16773365,
		lawngreen: 8190976,
		lemonchiffon: 16775885,
		lightblue: 11393254,
		lightcoral: 15761536,
		lightcyan: 14745599,
		lightgoldenrodyellow: 16448210,
		lightgray: 13882323,
		lightgreen: 9498256,
		lightgrey: 13882323,
		lightpink: 16758465,
		lightsalmon: 16752762,
		lightseagreen: 2142890,
		lightskyblue: 8900346,
		lightslategray: 7833753,
		lightslategrey: 7833753,
		lightsteelblue: 11584734,
		lightyellow: 16777184,
		lime: 65280,
		limegreen: 3329330,
		linen: 16445670,
		magenta: 16711935,
		maroon: 8388608,
		mediumaquamarine: 6737322,
		mediumblue: 205,
		mediumorchid: 12211667,
		mediumpurple: 9662683,
		mediumseagreen: 3978097,
		mediumslateblue: 8087790,
		mediumspringgreen: 64154,
		mediumturquoise: 4772300,
		mediumvioletred: 13047173,
		midnightblue: 1644912,
		mintcream: 16121850,
		mistyrose: 16770273,
		moccasin: 16770229,
		navajowhite: 16768685,
		navy: 128,
		oldlace: 16643558,
		olive: 8421376,
		olivedrab: 7048739,
		orange: 16753920,
		orangered: 16729344,
		orchid: 14315734,
		palegoldenrod: 15657130,
		palegreen: 10025880,
		paleturquoise: 11529966,
		palevioletred: 14381203,
		papayawhip: 16773077,
		peachpuff: 16767673,
		peru: 13468991,
		pink: 16761035,
		plum: 14524637,
		powderblue: 11591910,
		purple: 8388736,
		rebeccapurple: 6697881,
		red: 16711680,
		rosybrown: 12357519,
		royalblue: 4286945,
		saddlebrown: 9127187,
		salmon: 16416882,
		sandybrown: 16032864,
		seagreen: 3050327,
		seashell: 16774638,
		sienna: 10506797,
		silver: 12632256,
		skyblue: 8900331,
		slateblue: 6970061,
		slategray: 7372944,
		slategrey: 7372944,
		snow: 16775930,
		springgreen: 65407,
		steelblue: 4620980,
		tan: 13808780,
		teal: 32896,
		thistle: 14204888,
		tomato: 16737095,
		turquoise: 4251856,
		violet: 15631086,
		wheat: 16113331,
		white: 16777215,
		whitesmoke: 16119285,
		yellow: 16776960,
		yellowgreen: 10145074
	};
	var da = {
		h: 0,
		s: 0,
		l: 0
	};
	var fa = {
		h: 0,
		s: 0,
		l: 0
	};
	function pa(e, t, n) {
		return n < 0 && (n += 1), n > 1 && --n, n < 1 / 6 ? e + (t - e) * 6 * n : n < 1 / 2 ? t : n < 2 / 3 ? e + (t - e) * 6 * (2 / 3 - n) : e;
	}
	var U$3 = class {
		constructor(e, t, n) {
			return this.isColor = !0, this.r = 1, this.g = 1, this.b = 1, this.set(e, t, n);
		}
		set(e, t, n) {
			if (t === void 0 && n === void 0) {
				let t = e;
				t && t.isColor ? this.copy(t) : typeof t == `number` ? this.setHex(t) : typeof t == `string` && this.setStyle(t);
			} else this.setRGB(e, t, n);
			return this;
		}
		setScalar(e) {
			return this.r = e, this.g = e, this.b = e, this;
		}
		setHex(e, t = Sn) {
			return e = Math.floor(e), this.r = (e >> 16 & 255) / 255, this.g = (e >> 8 & 255) / 255, this.b = (e & 255) / 255, gi.colorSpaceToWorking(this, t), this;
		}
		setRGB(e, t, n, r = gi.workingColorSpace) {
			return this.r = e, this.g = t, this.b = n, gi.colorSpaceToWorking(this, r), this;
		}
		setHSL(e, t, n, r = gi.workingColorSpace) {
			if (e = Br(e, 1), t = I$2(t, 0, 1), n = I$2(n, 0, 1), t === 0) this.r = this.g = this.b = n;
			else {
				let r = n <= .5 ? n * (1 + t) : n + t - n * t, i = 2 * n - r;
				this.r = pa(i, r, e + 1 / 3), this.g = pa(i, r, e), this.b = pa(i, r, e - 1 / 3);
			}
			return gi.colorSpaceToWorking(this, r), this;
		}
		setStyle(e, t = Sn) {
			function n(t) {
				t !== void 0 && parseFloat(t) < 1 && N$2(`Color: Alpha component of ` + e + ` will be ignored.`);
			}
			let r;
			if (r = /^(\w+)\(([^\)]*)\)/.exec(e)) {
				let i, a = r[1], o = r[2];
				switch (a) {
					case `rgb`:
					case `rgba`:
						if (i = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o)) return n(i[4]), this.setRGB(Math.min(255, parseInt(i[1], 10)) / 255, Math.min(255, parseInt(i[2], 10)) / 255, Math.min(255, parseInt(i[3], 10)) / 255, t);
						if (i = /^\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o)) return n(i[4]), this.setRGB(Math.min(100, parseFloat(i[1])) / 100, Math.min(100, parseFloat(i[2])) / 100, Math.min(100, parseFloat(i[3])) / 100, t);
						break;
					case `hsl`:
					case `hsla`:
						if (i = /^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o)) return n(i[4]), this.setHSL(parseFloat(i[1]) / 360, parseFloat(i[2]) / 100, parseFloat(i[3]) / 100, t);
						break;
					default: N$2(`Color: Unknown color model ` + e);
				}
			} else if (r = /^\#([A-Fa-f\d]+)$/.exec(e)) {
				let n = r[1], i = n.length;
				if (i === 3) return this.setRGB(parseInt(n.charAt(0), 16) / 15, parseInt(n.charAt(1), 16) / 15, parseInt(n.charAt(2), 16) / 15, t);
				if (i === 6) return this.setHex(parseInt(n, 16), t);
				N$2(`Color: Invalid hex color ` + e);
			} else if (e && e.length > 0) return this.setColorName(e, t);
			return this;
		}
		setColorName(e, t = Sn) {
			let n = ua[e.toLowerCase()];
			return n === void 0 ? N$2(`Color: Unknown color ` + e) : this.setHex(n, t), this;
		}
		clone() {
			return new this.constructor(this.r, this.g, this.b);
		}
		copy(e) {
			return this.r = e.r, this.g = e.g, this.b = e.b, this;
		}
		copySRGBToLinear(e) {
			return this.r = _i(e.r), this.g = _i(e.g), this.b = _i(e.b), this;
		}
		copyLinearToSRGB(e) {
			return this.r = vi(e.r), this.g = vi(e.g), this.b = vi(e.b), this;
		}
		convertSRGBToLinear() {
			return this.copySRGBToLinear(this), this;
		}
		convertLinearToSRGB() {
			return this.copyLinearToSRGB(this), this;
		}
		getHex(e = Sn) {
			return gi.workingToColorSpace(ma.copy(this), e), Math.round(I$2(ma.r * 255, 0, 255)) * 65536 + Math.round(I$2(ma.g * 255, 0, 255)) * 256 + Math.round(I$2(ma.b * 255, 0, 255));
		}
		getHexString(e = Sn) {
			return (`000000` + this.getHex(e).toString(16)).slice(-6);
		}
		getHSL(e, t = gi.workingColorSpace) {
			gi.workingToColorSpace(ma.copy(this), t);
			let n = ma.r, r = ma.g, i = ma.b, a = Math.max(n, r, i), o = Math.min(n, r, i), s, c, l = (o + a) / 2;
			if (o === a) s = 0, c = 0;
			else {
				let e = a - o;
				switch (c = l <= .5 ? e / (a + o) : e / (2 - a - o), a) {
					case n:
						s = (r - i) / e + (r < i ? 6 : 0);
						break;
					case r:
						s = (i - n) / e + 2;
						break;
					case i: s = (n - r) / e + 4;
				}
				s /= 6;
			}
			return e.h = s, e.s = c, e.l = l, e;
		}
		getRGB(e, t = gi.workingColorSpace) {
			return gi.workingToColorSpace(ma.copy(this), t), e.r = ma.r, e.g = ma.g, e.b = ma.b, e;
		}
		getStyle(e = Sn) {
			gi.workingToColorSpace(ma.copy(this), e);
			let t = ma.r, n = ma.g, r = ma.b;
			return e === "srgb" ? `rgb(${Math.round(t * 255)},${Math.round(n * 255)},${Math.round(r * 255)})` : `color(${e} ${t.toFixed(3)} ${n.toFixed(3)} ${r.toFixed(3)})`;
		}
		offsetHSL(e, t, n) {
			return this.getHSL(da), this.setHSL(da.h + e, da.s + t, da.l + n);
		}
		add(e) {
			return this.r += e.r, this.g += e.g, this.b += e.b, this;
		}
		addColors(e, t) {
			return this.r = e.r + t.r, this.g = e.g + t.g, this.b = e.b + t.b, this;
		}
		addScalar(e) {
			return this.r += e, this.g += e, this.b += e, this;
		}
		sub(e) {
			return this.r = Math.max(0, this.r - e.r), this.g = Math.max(0, this.g - e.g), this.b = Math.max(0, this.b - e.b), this;
		}
		multiply(e) {
			return this.r *= e.r, this.g *= e.g, this.b *= e.b, this;
		}
		multiplyScalar(e) {
			return this.r *= e, this.g *= e, this.b *= e, this;
		}
		lerp(e, t) {
			return this.r += (e.r - this.r) * t, this.g += (e.g - this.g) * t, this.b += (e.b - this.b) * t, this;
		}
		lerpColors(e, t, n) {
			return this.r = e.r + (t.r - e.r) * n, this.g = e.g + (t.g - e.g) * n, this.b = e.b + (t.b - e.b) * n, this;
		}
		lerpHSL(e, t) {
			this.getHSL(da), e.getHSL(fa), da.s === 0 && (da.h = fa.h), fa.s === 0 && (fa.h = da.h);
			let n = Ur(da.h, fa.h, t), r = Ur(da.s, fa.s, t), i = Ur(da.l, fa.l, t);
			return this.setHSL(n, r, i), this;
		}
		setFromVector3(e) {
			return this.r = e.x, this.g = e.y, this.b = e.z, this;
		}
		applyMatrix3(e) {
			let t = this.r, n = this.g, r = this.b, i = e.elements;
			return this.r = i[0] * t + i[3] * n + i[6] * r, this.g = i[1] * t + i[4] * n + i[7] * r, this.b = i[2] * t + i[5] * n + i[8] * r, this;
		}
		equals(e) {
			return e.r === this.r && e.g === this.g && e.b === this.b;
		}
		fromArray(e, t = 0) {
			return this.r = e[t], this.g = e[t + 1], this.b = e[t + 2], this;
		}
		toArray(e = [], t = 0) {
			return e[t] = this.r, e[t + 1] = this.g, e[t + 2] = this.b, e;
		}
		fromBufferAttribute(e, t) {
			return this.r = e.getX(t), this.g = e.getY(t), this.b = e.getZ(t), this;
		}
		toJSON() {
			return this.getHex();
		}
		*[Symbol.iterator]() {
			yield this.r, yield this.g, yield this.b;
		}
	};
	var ma = new U$3();
	U$3.NAMES = ua;
	var _a = class extends H$4 {
		constructor() {
			super(), this.isScene = !0, this.type = `Scene`, this.background = null, this.environment = null, this.fog = null, this.backgroundBlurriness = 0, this.backgroundIntensity = 1, this.backgroundRotation = new Hi(), this.environmentIntensity = 1, this.environmentRotation = new Hi(), this.overrideMaterial = null, typeof __THREE_DEVTOOLS__ < `u` && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent(`observe`, { detail: this }));
		}
		copy(e, t) {
			return super.copy(e, t), this.background = e.background === null ? null : e.background.clone(), this.environment = e.environment === null ? null : e.environment.clone(), this.fog = e.fog === null ? null : e.fog.clone(), this.backgroundBlurriness = e.backgroundBlurriness, this.backgroundIntensity = e.backgroundIntensity, this.backgroundRotation.copy(e.backgroundRotation), this.environmentIntensity = e.environmentIntensity, this.environmentRotation.copy(e.environmentRotation), this.overrideMaterial = e.overrideMaterial === null ? null : e.overrideMaterial.clone(), this.matrixAutoUpdate = e.matrixAutoUpdate, this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return this.fog !== null && (t.object.fog = this.fog.toJSON()), t.object.backgroundBlurriness = this.backgroundBlurriness, t.object.backgroundIntensity = this.backgroundIntensity, t.object.backgroundRotation = this.backgroundRotation.toArray(), t.object.environmentIntensity = this.environmentIntensity, t.object.environmentRotation = this.environmentRotation.toArray(), t;
		}
	};
	var va = new R$3();
	var ya = new R$3();
	var ba = new R$3();
	var xa = new R$3();
	var Sa = new R$3();
	var Ca = new R$3();
	var wa = new R$3();
	var Ta = new R$3();
	var Ea = new R$3();
	var Da = new R$3();
	var Oa = new B$5();
	var ka = new B$5();
	var Aa = new B$5();
	var ja = class ja {
		constructor(e = new R$3(), t = new R$3(), n = new R$3()) {
			this.a = e, this.b = t, this.c = n;
		}
		static getNormal(e, t, n, r) {
			r.subVectors(n, t), va.subVectors(e, t), r.cross(va);
			let i = r.lengthSq();
			return i > 0 ? r.multiplyScalar(1 / Math.sqrt(i)) : r.set(0, 0, 0);
		}
		static getBarycoord(e, t, n, r, i) {
			va.subVectors(r, t), ya.subVectors(n, t), ba.subVectors(e, t);
			let a = va.dot(va), o = va.dot(ya), s = va.dot(ba), c = ya.dot(ya), l = ya.dot(ba), u = a * c - o * o;
			if (u === 0) return i.set(0, 0, 0), null;
			let d = 1 / u, f = (c * s - o * l) * d, p = (a * l - o * s) * d;
			return i.set(1 - f - p, p, f);
		}
		static containsPoint(e, t, n, r) {
			return this.getBarycoord(e, t, n, r, xa) !== null && xa.x >= 0 && xa.y >= 0 && xa.x + xa.y <= 1;
		}
		static getInterpolation(e, t, n, r, i, a, o, s) {
			return this.getBarycoord(e, t, n, r, xa) === null ? (s.x = 0, s.y = 0, `z` in s && (s.z = 0), `w` in s && (s.w = 0), null) : (s.setScalar(0), s.addScaledVector(i, xa.x), s.addScaledVector(a, xa.y), s.addScaledVector(o, xa.z), s);
		}
		static getInterpolatedAttribute(e, t, n, r, i, a) {
			return Oa.setScalar(0), ka.setScalar(0), Aa.setScalar(0), Oa.fromBufferAttribute(e, t), ka.fromBufferAttribute(e, n), Aa.fromBufferAttribute(e, r), a.setScalar(0), a.addScaledVector(Oa, i.x), a.addScaledVector(ka, i.y), a.addScaledVector(Aa, i.z), a;
		}
		static isFrontFacing(e, t, n, r) {
			return va.subVectors(n, t), ya.subVectors(e, t), va.cross(ya).dot(r) < 0;
		}
		set(e, t, n) {
			return this.a.copy(e), this.b.copy(t), this.c.copy(n), this;
		}
		setFromPointsAndIndices(e, t, n, r) {
			return this.a.copy(e[t]), this.b.copy(e[n]), this.c.copy(e[r]), this;
		}
		setFromAttributeAndIndices(e, t, n, r) {
			return this.a.fromBufferAttribute(e, t), this.b.fromBufferAttribute(e, n), this.c.fromBufferAttribute(e, r), this;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			return this.a.copy(e.a), this.b.copy(e.b), this.c.copy(e.c), this;
		}
		getArea() {
			return va.subVectors(this.c, this.b), ya.subVectors(this.a, this.b), va.cross(ya).length() * .5;
		}
		getMidpoint(e) {
			return e.addVectors(this.a, this.b).add(this.c).multiplyScalar(1 / 3);
		}
		getNormal(e) {
			return ja.getNormal(this.a, this.b, this.c, e);
		}
		getPlane(e) {
			return e.setFromCoplanarPoints(this.a, this.b, this.c);
		}
		getBarycoord(e, t) {
			return ja.getBarycoord(e, this.a, this.b, this.c, t);
		}
		getInterpolation(e, t, n, r, i) {
			return ja.getInterpolation(e, this.a, this.b, this.c, t, n, r, i);
		}
		containsPoint(e) {
			return ja.containsPoint(e, this.a, this.b, this.c);
		}
		isFrontFacing(e) {
			return ja.isFrontFacing(this.a, this.b, this.c, e);
		}
		intersectsBox(e) {
			return e.intersectsTriangle(this);
		}
		closestPointToPoint(e, t) {
			let n = this.a, r = this.b, i = this.c, a, o;
			Sa.subVectors(r, n), Ca.subVectors(i, n), Ta.subVectors(e, n);
			let s = Sa.dot(Ta), c = Ca.dot(Ta);
			if (s <= 0 && c <= 0) return t.copy(n);
			Ea.subVectors(e, r);
			let l = Sa.dot(Ea), u = Ca.dot(Ea);
			if (l >= 0 && u <= l) return t.copy(r);
			let d = s * u - l * c;
			if (d <= 0 && s >= 0 && l <= 0 && s - l > 0) return a = s / (s - l), t.copy(n).addScaledVector(Sa, a);
			Da.subVectors(e, i);
			let f = Sa.dot(Da), p = Ca.dot(Da);
			if (p >= 0 && f <= p) return t.copy(i);
			let m = f * c - s * p;
			if (m <= 0 && c >= 0 && p <= 0) return o = c / (c - p), t.copy(n).addScaledVector(Ca, o);
			let h = l * p - f * u;
			if (h <= 0 && u - l >= 0 && f - p >= 0) return wa.subVectors(i, r), o = (u - l) / (u - l + (f - p)), t.copy(r).addScaledVector(wa, o);
			let g = 1 / (h + m + d);
			return a = m * g, o = d * g, t.copy(n).addScaledVector(Sa, a).addScaledVector(Ca, o);
		}
		equals(e) {
			return e.a.equals(this.a) && e.b.equals(this.b) && e.c.equals(this.c);
		}
	};
	var Ma = class {
		constructor(e = new R$3(1 / 0, 1 / 0, 1 / 0), t = new R$3(-1 / 0, -1 / 0, -1 / 0)) {
			this.isBox3 = !0, this.min = e, this.max = t;
		}
		set(e, t) {
			return this.min.copy(e), this.max.copy(t), this;
		}
		setFromArray(e) {
			this.makeEmpty();
			for (let t = 0, n = e.length; t < n; t += 3) this.expandByPoint(Pa.fromArray(e, t));
			return this;
		}
		setFromBufferAttribute(e) {
			this.makeEmpty();
			for (let t = 0, n = e.count; t < n; t++) this.expandByPoint(Pa.fromBufferAttribute(e, t));
			return this;
		}
		setFromPoints(e) {
			this.makeEmpty();
			for (let t = 0, n = e.length; t < n; t++) this.expandByPoint(e[t]);
			return this;
		}
		setFromCenterAndSize(e, t) {
			let n = Pa.copy(t).multiplyScalar(.5);
			return this.min.copy(e).sub(n), this.max.copy(e).add(n), this;
		}
		setFromObject(e, t = !1) {
			return this.makeEmpty(), this.expandByObject(e, t);
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			return this.min.copy(e.min), this.max.copy(e.max), this;
		}
		makeEmpty() {
			return this.min.x = this.min.y = this.min.z = 1 / 0, this.max.x = this.max.y = this.max.z = -1 / 0, this;
		}
		isEmpty() {
			return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
		}
		getCenter(e) {
			return this.isEmpty() ? e.set(0, 0, 0) : e.addVectors(this.min, this.max).multiplyScalar(.5);
		}
		getSize(e) {
			return this.isEmpty() ? e.set(0, 0, 0) : e.subVectors(this.max, this.min);
		}
		expandByPoint(e) {
			return this.min.min(e), this.max.max(e), this;
		}
		expandByVector(e) {
			return this.min.sub(e), this.max.add(e), this;
		}
		expandByScalar(e) {
			return this.min.addScalar(-e), this.max.addScalar(e), this;
		}
		expandByObject(e, t = !1) {
			e.updateWorldMatrix(!1, !1);
			let n = e.geometry;
			if (n !== void 0) {
				let r = n.getAttribute(`position`);
				if (t === !0 && r !== void 0 && e.isInstancedMesh !== !0 && e.isBatchedMesh !== !0) for (let t = 0, n = r.count; t < n; t++) e.isMesh === !0 ? e.getVertexPosition(t, Pa) : Pa.fromBufferAttribute(r, t), Pa.applyMatrix4(e.matrixWorld), this.expandByPoint(Pa);
				else e.boundingBox === void 0 ? (n.boundingBox === null && n.computeBoundingBox(), Fa.copy(n.boundingBox)) : (e.boundingBox === null && e.computeBoundingBox(), Fa.copy(e.boundingBox)), Fa.applyMatrix4(e.matrixWorld), this.union(Fa);
			}
			let r = e.children;
			for (let e = 0, n = r.length; e < n; e++) this.expandByObject(r[e], t);
			return this;
		}
		containsPoint(e) {
			return e.x >= this.min.x && e.x <= this.max.x && e.y >= this.min.y && e.y <= this.max.y && e.z >= this.min.z && e.z <= this.max.z;
		}
		containsBox(e) {
			return this.min.x <= e.min.x && e.max.x <= this.max.x && this.min.y <= e.min.y && e.max.y <= this.max.y && this.min.z <= e.min.z && e.max.z <= this.max.z;
		}
		getParameter(e, t) {
			return t.set((e.x - this.min.x) / (this.max.x - this.min.x), (e.y - this.min.y) / (this.max.y - this.min.y), (e.z - this.min.z) / (this.max.z - this.min.z));
		}
		intersectsBox(e) {
			return e.max.x >= this.min.x && e.min.x <= this.max.x && e.max.y >= this.min.y && e.min.y <= this.max.y && e.max.z >= this.min.z && e.min.z <= this.max.z;
		}
		intersectsSphere(e) {
			return !e.isEmpty() && (this.clampPoint(e.center, Pa), Pa.distanceToSquared(e.center) <= e.radius * e.radius);
		}
		intersectsPlane(e) {
			let t, n;
			return e.normal.x > 0 ? (t = e.normal.x * this.min.x, n = e.normal.x * this.max.x) : (t = e.normal.x * this.max.x, n = e.normal.x * this.min.x), e.normal.y > 0 ? (t += e.normal.y * this.min.y, n += e.normal.y * this.max.y) : (t += e.normal.y * this.max.y, n += e.normal.y * this.min.y), e.normal.z > 0 ? (t += e.normal.z * this.min.z, n += e.normal.z * this.max.z) : (t += e.normal.z * this.max.z, n += e.normal.z * this.min.z), t <= -e.constant && n >= -e.constant;
		}
		intersectsTriangle(e) {
			if (this.isEmpty() || (this.getCenter(Ha), Ua.subVectors(this.max, Ha), Ia.subVectors(e.a, Ha), La.subVectors(e.b, Ha), Ra.subVectors(e.c, Ha), !qa(Ka, Ia, La, Ra, Ua))) return !1;
			za.subVectors(La, Ia), Ba.subVectors(Ra, La), Va.subVectors(Ia, Ra);
			let t = [
				0,
				-za.z,
				za.y,
				0,
				-Ba.z,
				Ba.y,
				0,
				-Va.z,
				Va.y,
				za.z,
				0,
				-za.x,
				Ba.z,
				0,
				-Ba.x,
				Va.z,
				0,
				-Va.x,
				-za.y,
				za.x,
				0,
				-Ba.y,
				Ba.x,
				0,
				-Va.y,
				Va.x,
				0
			];
			return qa(t, Ia, La, Ra, Ua) ? (Wa.crossVectors(za, Ba), t = [
				Wa.x,
				Wa.y,
				Wa.z
			], qa(t, Ia, La, Ra, Ua)) : !1;
		}
		clampPoint(e, t) {
			return t.copy(e).clamp(this.min, this.max);
		}
		distanceToPoint(e) {
			return this.clampPoint(e, Pa).distanceTo(e);
		}
		getBoundingSphere(e) {
			return this.isEmpty() ? e.makeEmpty() : (this.getCenter(e.center), e.radius = this.getSize(Pa).length() * .5), e;
		}
		intersect(e) {
			return this.min.max(e.min), this.max.min(e.max), this.isEmpty() && this.makeEmpty(), this;
		}
		union(e) {
			return this.min.min(e.min), this.max.max(e.max), this;
		}
		applyMatrix4(e) {
			return this.isEmpty() || (Na[0].set(this.min.x, this.min.y, this.min.z).applyMatrix4(e), Na[1].set(this.min.x, this.min.y, this.max.z).applyMatrix4(e), Na[2].set(this.min.x, this.max.y, this.min.z).applyMatrix4(e), Na[3].set(this.min.x, this.max.y, this.max.z).applyMatrix4(e), Na[4].set(this.max.x, this.min.y, this.min.z).applyMatrix4(e), Na[5].set(this.max.x, this.min.y, this.max.z).applyMatrix4(e), Na[6].set(this.max.x, this.max.y, this.min.z).applyMatrix4(e), Na[7].set(this.max.x, this.max.y, this.max.z).applyMatrix4(e), this.setFromPoints(Na)), this;
		}
		translate(e) {
			return this.min.add(e), this.max.add(e), this;
		}
		equals(e) {
			return e.min.equals(this.min) && e.max.equals(this.max);
		}
		toJSON() {
			return {
				min: this.min.toArray(),
				max: this.max.toArray()
			};
		}
		fromJSON(e) {
			return this.min.fromArray(e.min), this.max.fromArray(e.max), this;
		}
	};
	var Na = [
		new R$3(),
		new R$3(),
		new R$3(),
		new R$3(),
		new R$3(),
		new R$3(),
		new R$3(),
		new R$3()
	];
	var Pa = new R$3();
	var Fa = new Ma();
	var Ia = new R$3();
	var La = new R$3();
	var Ra = new R$3();
	var za = new R$3();
	var Ba = new R$3();
	var Va = new R$3();
	var Ha = new R$3();
	var Ua = new R$3();
	var Wa = new R$3();
	var Ga = new R$3();
	var Ka = [
		1,
		0,
		0,
		0,
		1,
		0,
		0,
		0,
		1
	];
	function qa(e, t, n, r, i) {
		for (let a = 0, o = e.length - 3; a <= o; a += 3) {
			Ga.fromArray(e, a);
			let o = i.x * Math.abs(Ga.x) + i.y * Math.abs(Ga.y) + i.z * Math.abs(Ga.z), s = t.dot(Ga), c = n.dot(Ga), l = r.dot(Ga);
			if (Math.max(-Math.max(s, c, l), Math.min(s, c, l)) > o) return !1;
		}
		return !0;
	}
	var W$2 = new R$3();
	var Ja = new L$2();
	var Ya = 0;
	var G$3 = class extends Fr {
		constructor(e, t, n = !1) {
			if (super(), Array.isArray(e)) throw TypeError(`THREE.BufferAttribute: array should be a Typed Array.`);
			this.isBufferAttribute = !0, Object.defineProperty(this, "id", { value: Ya++ }), this.name = ``, this.array = e, this.itemSize = t, this.count = e === void 0 ? 0 : e.length / t, this.normalized = n, this.usage = $n, this.updateRanges = [], this.gpuType = $e$1, this.version = 0, this._normalizationScale = e === void 0 ? void 0 : ii(e);
		}
		onUploadCallback() {}
		set needsUpdate(e) {
			e === !0 && this.version++;
		}
		setUsage(e) {
			return this.usage = e, this;
		}
		addUpdateRange(e, t) {
			this.updateRanges.push({
				start: e,
				count: t
			});
		}
		clearUpdateRanges() {
			this.updateRanges.length = 0;
		}
		copy(e) {
			return this.name = e.name, this.array = new e.array.constructor(e.array), this.itemSize = e.itemSize, this.count = e.count, this.normalized = e.normalized, this.usage = e.usage, this.gpuType = e.gpuType, this._normalizationScale = e._normalizationScale, this;
		}
		copyAt(e, t, n) {
			e *= this.itemSize, n *= t.itemSize;
			for (let r = 0, i = this.itemSize; r < i; r++) this.array[e + r] = t.array[n + r];
			return this;
		}
		copyArray(e) {
			return this.array.set(e), this;
		}
		applyMatrix3(e) {
			if (this.itemSize === 2) for (let t = 0, n = this.count; t < n; t++) Ja.fromBufferAttribute(this, t), Ja.applyMatrix3(e), this.setXY(t, Ja.x, Ja.y);
			else if (this.itemSize === 3) for (let t = 0, n = this.count; t < n; t++) W$2.fromBufferAttribute(this, t), W$2.applyMatrix3(e), this.setXYZ(t, W$2.x, W$2.y, W$2.z);
			return this;
		}
		applyMatrix4(e) {
			for (let t = 0, n = this.count; t < n; t++) W$2.fromBufferAttribute(this, t), W$2.applyMatrix4(e), this.setXYZ(t, W$2.x, W$2.y, W$2.z);
			return this;
		}
		applyNormalMatrix(e) {
			for (let t = 0, n = this.count; t < n; t++) W$2.fromBufferAttribute(this, t), W$2.applyNormalMatrix(e), this.setXYZ(t, W$2.x, W$2.y, W$2.z);
			return this;
		}
		transformDirection(e) {
			for (let t = 0, n = this.count; t < n; t++) W$2.fromBufferAttribute(this, t), W$2.transformDirection(e), this.setXYZ(t, W$2.x, W$2.y, W$2.z);
			return this;
		}
		set(e, t = 0) {
			return this.array.set(e, t), this;
		}
		getComponent(e, t) {
			let n = this.array[e * this.itemSize + t];
			return this.normalized && (n = this._denormalize(n)), n;
		}
		setComponent(e, t, n) {
			return this.normalized && (n = this._normalize(n)), this.array[e * this.itemSize + t] = n, this;
		}
		getX(e) {
			let t = this.array[e * this.itemSize];
			return this.normalized && (t = this._denormalize(t)), t;
		}
		setX(e, t) {
			return this.normalized && (t = this._normalize(t)), this.array[e * this.itemSize] = t, this;
		}
		getY(e) {
			let t = this.array[e * this.itemSize + 1];
			return this.normalized && (t = this._denormalize(t)), t;
		}
		setY(e, t) {
			return this.normalized && (t = this._normalize(t)), this.array[e * this.itemSize + 1] = t, this;
		}
		getZ(e) {
			let t = this.array[e * this.itemSize + 2];
			return this.normalized && (t = this._denormalize(t)), t;
		}
		setZ(e, t) {
			return this.normalized && (t = this._normalize(t)), this.array[e * this.itemSize + 2] = t, this;
		}
		getW(e) {
			let t = this.array[e * this.itemSize + 3];
			return this.normalized && (t = this._denormalize(t)), t;
		}
		setW(e, t) {
			return this.normalized && (t = this._normalize(t)), this.array[e * this.itemSize + 3] = t, this;
		}
		setXY(e, t, n) {
			return e *= this.itemSize, this.normalized && (t = this._normalize(t), n = this._normalize(n)), this.array[e + 0] = t, this.array[e + 1] = n, this;
		}
		setXYZ(e, t, n, r) {
			return e *= this.itemSize, this.normalized && (t = this._normalize(t), n = this._normalize(n), r = this._normalize(r)), this.array[e + 0] = t, this.array[e + 1] = n, this.array[e + 2] = r, this;
		}
		setXYZW(e, t, n, r, i) {
			return e *= this.itemSize, this.normalized && (t = this._normalize(t), n = this._normalize(n), r = this._normalize(r), i = this._normalize(i)), this.array[e + 0] = t, this.array[e + 1] = n, this.array[e + 2] = r, this.array[e + 3] = i, this;
		}
		onUpload(e) {
			return this.onUploadCallback = e, this;
		}
		clone() {
			return new this.constructor(this.array, this.itemSize).copy(this);
		}
		toJSON() {
			let e = {
				itemSize: this.itemSize,
				type: this.array.constructor.name,
				array: Array.from(this.array),
				normalized: this.normalized
			};
			return e.name = this.name, e.usage = this.usage, e.gpuType = this.gpuType, e;
		}
		dispose() {
			this.dispatchEvent({ type: `dispose` });
		}
		_denormalize(e) {
			let t = this._normalizationScale;
			return t === void 0 ? ai(e, this.array) : Math.max(e / t, -1);
		}
		_normalize(e) {
			let t = this._normalizationScale;
			return t === void 0 ? oi(e, this.array) : Math.round(e * t);
		}
	};
	var Xa = class extends G$3 {
		constructor(e, t, n) {
			super(new Int8Array(e), t, n);
		}
	};
	var Za = class extends G$3 {
		constructor(e, t, n) {
			super(new Uint8Array(e), t, n);
		}
	};
	var $a = class extends G$3 {
		constructor(e, t, n) {
			super(new Int16Array(e), t, n);
		}
	};
	var eo = class extends G$3 {
		constructor(e, t, n) {
			super(new Uint16Array(e), t, n);
		}
	};
	var to = class extends G$3 {
		constructor(e, t, n) {
			super(new Int32Array(e), t, n);
		}
	};
	var no = class extends G$3 {
		constructor(e, t, n) {
			super(new Uint32Array(e), t, n);
		}
	};
	var K$2 = class extends G$3 {
		constructor(e, t, n) {
			super(new Float32Array(e), t, n);
		}
	};
	var io = new Ma();
	var ao = new R$3();
	var oo = new R$3();
	var q$3 = class {
		constructor(e = new R$3(), t = -1) {
			this.isSphere = !0, this.center = e, this.radius = t;
		}
		set(e, t) {
			return this.center.copy(e), this.radius = t, this;
		}
		setFromPoints(e, t) {
			let n = this.center;
			t === void 0 ? io.setFromPoints(e).getCenter(n) : n.copy(t);
			let r = 0;
			for (let t = 0, i = e.length; t < i; t++) r = Math.max(r, n.distanceToSquared(e[t]));
			return this.radius = Math.sqrt(r), this;
		}
		copy(e) {
			return this.center.copy(e.center), this.radius = e.radius, this;
		}
		isEmpty() {
			return this.radius < 0;
		}
		makeEmpty() {
			return this.center.set(0, 0, 0), this.radius = -1, this;
		}
		containsPoint(e) {
			return this.radius >= 0 && e.distanceToSquared(this.center) <= this.radius * this.radius;
		}
		distanceToPoint(e) {
			return e.distanceTo(this.center) - this.radius;
		}
		intersectsSphere(e) {
			if (this.isEmpty() || e.isEmpty()) return !1;
			let t = this.radius + e.radius;
			return e.center.distanceToSquared(this.center) <= t * t;
		}
		intersectsBox(e) {
			return e.intersectsSphere(this);
		}
		intersectsPlane(e) {
			return Math.abs(e.distanceToPoint(this.center)) <= this.radius;
		}
		clampPoint(e, t) {
			let n = this.center.distanceToSquared(e);
			return t.copy(e), n > this.radius * this.radius && (t.sub(this.center).normalize(), t.multiplyScalar(this.radius).add(this.center)), t;
		}
		getBoundingBox(e) {
			return this.isEmpty() ? (e.makeEmpty(), e) : (e.set(this.center, this.center), e.expandByScalar(this.radius), e);
		}
		applyMatrix4(e) {
			return this.center.applyMatrix4(e), this.radius *= e.getMaxScaleOnAxis(), this;
		}
		translate(e) {
			return this.center.add(e), this;
		}
		expandByPoint(e) {
			if (this.isEmpty()) return this.center.copy(e), this.radius = 0, this;
			ao.subVectors(e, this.center);
			let t = ao.lengthSq();
			if (t > this.radius * this.radius) {
				let e = Math.sqrt(t), n = (e - this.radius) * .5;
				this.center.addScaledVector(ao, n / e), this.radius += n;
			}
			return this;
		}
		union(e) {
			return e.isEmpty() ? this : this.isEmpty() ? (this.copy(e), this) : (this.center.equals(e.center) === !0 ? this.radius = Math.max(this.radius, e.radius) : (oo.subVectors(e.center, this.center).setLength(e.radius), this.expandByPoint(ao.copy(e.center).add(oo)), this.expandByPoint(ao.copy(e.center).sub(oo))), this);
		}
		equals(e) {
			return e.center.equals(this.center) && e.radius === this.radius;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		toJSON() {
			return {
				radius: this.radius,
				center: this.center.toArray()
			};
		}
		fromJSON(e) {
			return this.radius = e.radius, this.center.fromArray(e.center), this;
		}
	};
	var so = 0;
	var co = new V$5();
	var lo = new H$4();
	var uo = new R$3();
	var fo = new Ma();
	var po = new Ma();
	var mo = new R$3();
	var ho = new R$3();
	var go = new R$3();
	var J$3 = class J$3 extends Fr {
		constructor() {
			super(), this.isBufferGeometry = !0, Object.defineProperty(this, "id", { value: so++ }), this.uuid = zr(), this.name = ``, this.type = `BufferGeometry`, this.index = null, this.indirect = null, this.indirectOffset = 0, this.attributes = {}, this.morphAttributes = {}, this.morphTargetsRelative = !1, this.groups = [], this.boundingBox = null, this.boundingSphere = null, this.drawRange = {
				start: 0,
				count: 1 / 0
			}, this.userData = {}, this._transformed = !1;
		}
		getIndex() {
			return this.index;
		}
		setIndex(e) {
			return this.index = Array.isArray(e) ? new (_r(e) ? no : eo)(e, 1) : e, this;
		}
		setIndirect(e, t = 0) {
			return this.indirect = e, this.indirectOffset = t, this;
		}
		getIndirect() {
			return this.indirect;
		}
		getAttribute(e) {
			return this.attributes[e];
		}
		setAttribute(e, t) {
			return this.attributes[e] = t, this;
		}
		deleteAttribute(e) {
			return delete this.attributes[e], this;
		}
		hasAttribute(e) {
			return this.attributes[e] !== void 0;
		}
		addGroup(e, t, n = 0) {
			this.groups.push({
				start: e,
				count: t,
				materialIndex: n
			});
		}
		clearGroups() {
			this.groups = [];
		}
		setDrawRange(e, t) {
			this.drawRange.start = e, this.drawRange.count = t;
		}
		applyMatrix4(e) {
			let t = this.attributes.position;
			t !== void 0 && (t.applyMatrix4(e), t.needsUpdate = !0);
			let n = this.attributes.normal;
			if (n !== void 0) {
				let t = new di().getNormalMatrix(e);
				n.applyNormalMatrix(t), n.needsUpdate = !0;
			}
			let r = this.attributes.tangent;
			return r !== void 0 && (r.transformDirection(e), r.needsUpdate = !0), this.boundingBox !== null && this.computeBoundingBox(), this.boundingSphere !== null && this.computeBoundingSphere(), this._transformed = !0, this;
		}
		applyQuaternion(e) {
			return co.makeRotationFromQuaternion(e), this.applyMatrix4(co), this;
		}
		rotateX(e) {
			return co.makeRotationX(e), this.applyMatrix4(co), this;
		}
		rotateY(e) {
			return co.makeRotationY(e), this.applyMatrix4(co), this;
		}
		rotateZ(e) {
			return co.makeRotationZ(e), this.applyMatrix4(co), this;
		}
		translate(e, t, n) {
			return co.makeTranslation(e, t, n), this.applyMatrix4(co), this;
		}
		scale(e, t, n) {
			return co.makeScale(e, t, n), this.applyMatrix4(co), this;
		}
		lookAt(e) {
			return lo.lookAt(e), lo.updateMatrix(), this.applyMatrix4(lo.matrix), this;
		}
		center() {
			return this.computeBoundingBox(), this.boundingBox.getCenter(uo).negate(), this.translate(uo.x, uo.y, uo.z), this;
		}
		setFromPoints(e) {
			let t = this.getAttribute(`position`);
			if (t === void 0) {
				let t = [];
				for (let n = 0, r = e.length; n < r; n++) {
					let r = e[n];
					t.push(r.x, r.y, r.z || 0);
				}
				this.setAttribute(`position`, new K$2(t, 3));
			} else {
				let n = Math.min(e.length, t.count);
				for (let r = 0; r < n; r++) {
					let n = e[r];
					t.setXYZ(r, n.x, n.y, n.z || 0);
				}
				e.length > t.count && N$2(`BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry.`), t.needsUpdate = !0;
			}
			return this;
		}
		computeBoundingBox() {
			this.boundingBox === null && (this.boundingBox = new Ma());
			let e = this.attributes.position, t = this.morphAttributes.position;
			if (e && e.isGLBufferAttribute) P$2(`BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.`, this), this.boundingBox.set(new R$3(-1 / 0, -1 / 0, -1 / 0), new R$3(1 / 0, 1 / 0, 1 / 0));
			else {
				if (e !== void 0) {
					if (this.boundingBox.setFromBufferAttribute(e), t) for (let e = 0, n = t.length; e < n; e++) {
						let n = t[e];
						fo.setFromBufferAttribute(n), this.morphTargetsRelative ? (ho.addVectors(this.boundingBox.min, fo.min), go.addVectors(this.boundingBox.max, fo.max), this.boundingBox.expandByPoint(ho), this.boundingBox.expandByPoint(go)) : (this.boundingBox.expandByPoint(fo.min), this.boundingBox.expandByPoint(fo.max));
					}
				} else this.boundingBox.makeEmpty();
				(isNaN(this.boundingBox.min.x) || isNaN(this.boundingBox.min.y) || isNaN(this.boundingBox.min.z)) && P$2(`BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.`, this);
			}
		}
		computeBoundingSphere() {
			this.boundingSphere === null && (this.boundingSphere = new q$3());
			let e = this.attributes.position, t = this.morphAttributes.position;
			if (e && e.isGLBufferAttribute) P$2(`BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.`, this), this.boundingSphere.set(new R$3(), 1 / 0);
			else if (e) {
				let n = this.boundingSphere.center;
				if (fo.setFromBufferAttribute(e), t) for (let e = 0, n = t.length; e < n; e++) {
					let n = t[e];
					po.setFromBufferAttribute(n), this.morphTargetsRelative ? (ho.addVectors(fo.min, po.min), go.addVectors(fo.max, po.max), fo.expandByPoint(ho), fo.expandByPoint(go)) : (fo.expandByPoint(po.min), fo.expandByPoint(po.max));
				}
				fo.getCenter(n);
				let r = 0;
				for (let t = 0, i = e.count; t < i; t++) mo.fromBufferAttribute(e, t), r = Math.max(r, n.distanceToSquared(mo));
				if (t) for (let i = 0, a = t.length; i < a; i++) {
					let a = t[i], o = this.morphTargetsRelative;
					for (let t = 0, i = a.count; t < i; t++) mo.fromBufferAttribute(a, t), o && (uo.fromBufferAttribute(e, t), mo.add(uo)), r = Math.max(r, n.distanceToSquared(mo));
				}
				this.boundingSphere.radius = Math.sqrt(r), isNaN(this.boundingSphere.radius) && P$2(`BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.`, this);
			}
		}
		computeTangents() {
			let e = this.index, t = this.attributes;
			if (e === null || t.position === void 0 || t.normal === void 0 || t.uv === void 0) {
				P$2(`BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)`);
				return;
			}
			let n = t.position, r = t.normal, i = t.uv, a = this.getAttribute(`tangent`);
			(a === void 0 || a.count !== n.count) && (a = new G$3(new Float32Array(4 * n.count), 4), this.setAttribute(`tangent`, a));
			let o = [], s = [], c = new Uint8Array(n.count);
			for (let e = 0; e < n.count; e++) o[e] = new R$3(), s[e] = new R$3();
			let l = new R$3(), u = new R$3(), d = new R$3(), f = new L$2(), p = new L$2(), m = new L$2(), h = new R$3(), g = new R$3();
			function _(e, t, r) {
				c[e] = c[t] = c[r] = 1, l.fromBufferAttribute(n, e), u.fromBufferAttribute(n, t), d.fromBufferAttribute(n, r), f.fromBufferAttribute(i, e), p.fromBufferAttribute(i, t), m.fromBufferAttribute(i, r), u.sub(l), d.sub(l), p.sub(f), m.sub(f);
				let a = 1 / (p.x * m.y - m.x * p.y);
				isFinite(a) && (h.copy(u).multiplyScalar(m.y).addScaledVector(d, -p.y).multiplyScalar(a), g.copy(d).multiplyScalar(p.x).addScaledVector(u, -m.x).multiplyScalar(a), o[e].add(h), o[t].add(h), o[r].add(h), s[e].add(g), s[t].add(g), s[r].add(g));
			}
			let v = this.groups;
			v.length === 0 && (v = [{
				start: 0,
				count: e.count
			}]);
			for (let t = 0, n = v.length; t < n; ++t) {
				let n = v[t], r = n.start, i = n.count;
				for (let t = r, n = Math.min(e.count, r + i); t < n; t += 3) _(e.getX(t + 0), e.getX(t + 1), e.getX(t + 2));
			}
			let y = new R$3(), b = new R$3(), x = new R$3(), S = new R$3();
			function C(e) {
				x.fromBufferAttribute(r, e), S.copy(x);
				let t = o[e];
				y.copy(t), y.sub(x.multiplyScalar(x.dot(t))).normalize(), y.lengthSq() === 0 && (Math.abs(S.x) < .9 ? y.set(1, 0, 0) : y.set(0, 1, 0), y.crossVectors(S, y).normalize()), b.crossVectors(S, t);
				let n = b.dot(s[e]) < 0 ? -1 : 1;
				a.setXYZW(e, y.x, y.y, y.z, n);
			}
			for (let e = 0, t = n.count; e < t; ++e) c[e] && C(e);
			this._transformed = !0;
		}
		computeVertexNormals() {
			let e = this.index, t = this.getAttribute(`position`);
			if (t !== void 0) {
				let n = this.getAttribute(`normal`);
				if (n === void 0 || n.count !== t.count) n = new G$3(new Float32Array(t.count * 3), 3), this.setAttribute(`normal`, n);
				else for (let e = 0, t = n.count; e < t; e++) n.setXYZ(e, 0, 0, 0);
				let r = new R$3(), i = new R$3(), a = new R$3(), o = new R$3(), s = new R$3(), c = new R$3(), l = new R$3(), u = new R$3();
				if (e) for (let d = 0, f = e.count; d < f; d += 3) {
					let f = e.getX(d + 0), p = e.getX(d + 1), m = e.getX(d + 2);
					r.fromBufferAttribute(t, f), i.fromBufferAttribute(t, p), a.fromBufferAttribute(t, m), l.subVectors(a, i), u.subVectors(r, i), l.cross(u), o.fromBufferAttribute(n, f), s.fromBufferAttribute(n, p), c.fromBufferAttribute(n, m), o.add(l), s.add(l), c.add(l), n.setXYZ(f, o.x, o.y, o.z), n.setXYZ(p, s.x, s.y, s.z), n.setXYZ(m, c.x, c.y, c.z);
				}
				else for (let e = 0, o = t.count; e < o; e += 3) r.fromBufferAttribute(t, e + 0), i.fromBufferAttribute(t, e + 1), a.fromBufferAttribute(t, e + 2), l.subVectors(a, i), u.subVectors(r, i), l.cross(u), n.setXYZ(e + 0, l.x, l.y, l.z), n.setXYZ(e + 1, l.x, l.y, l.z), n.setXYZ(e + 2, l.x, l.y, l.z);
				this.normalizeNormals(), n.needsUpdate = !0;
			}
		}
		normalizeNormals() {
			let e = this.attributes.normal;
			for (let t = 0, n = e.count; t < n; t++) mo.fromBufferAttribute(e, t), mo.normalize(), e.setXYZ(t, mo.x, mo.y, mo.z);
		}
		toNonIndexed() {
			function e(e, t) {
				let n = e.array, r = e.itemSize, i = e.normalized, a = new n.constructor(t.length * r), o = 0, s = 0;
				for (let i = 0, c = t.length; i < c; i++) {
					o = e.isInterleavedBufferAttribute ? t[i] * e.data.stride + e.offset : t[i] * r;
					for (let e = 0; e < r; e++) a[s++] = n[o++];
				}
				return new G$3(a, r, i);
			}
			if (this.index === null) return N$2(`BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed.`), this;
			let t = new J$3(), n = this.index.array, r = this.attributes;
			for (let i in r) {
				let a = r[i], o = e(a, n);
				t.setAttribute(i, o);
			}
			let i = this.morphAttributes;
			for (let r in i) {
				let a = [], o = i[r];
				for (let t = 0, r = o.length; t < r; t++) {
					let r = o[t], i = e(r, n);
					a.push(i);
				}
				t.morphAttributes[r] = a;
			}
			t.morphTargetsRelative = this.morphTargetsRelative;
			let a = this.groups;
			for (let e = 0, n = a.length; e < n; e++) {
				let n = a[e];
				t.addGroup(n.start, n.count, n.materialIndex);
			}
			return t;
		}
		toJSON() {
			let e = { metadata: {
				version: 4.7,
				type: `BufferGeometry`,
				generator: `BufferGeometry.toJSON`
			} };
			if (e.uuid = this.uuid, e.type = this.parameters !== void 0 && this._transformed === !0 ? `BufferGeometry` : this.type, e.name = this.name, Object.keys(this.userData).length > 0 && (e.userData = this.userData), this.parameters !== void 0 && this._transformed !== !0) {
				let t = this.parameters;
				for (let n in t) t[n] !== void 0 && (e[n] = t[n]);
				return e;
			}
			e.data = { attributes: {} };
			let t = this.index;
			t !== null && (e.data.index = {
				type: t.array.constructor.name,
				array: Array.prototype.slice.call(t.array)
			});
			let n = this.attributes;
			for (let t in n) {
				let r = n[t];
				e.data.attributes[t] = r.toJSON(e.data);
			}
			let r = {}, i = !1;
			for (let t in this.morphAttributes) {
				let n = this.morphAttributes[t], a = [];
				for (let t = 0, r = n.length; t < r; t++) {
					let r = n[t];
					a.push(r.toJSON(e.data));
				}
				a.length > 0 && (r[t] = a, i = !0);
			}
			i && (e.data.morphAttributes = r, e.data.morphTargetsRelative = this.morphTargetsRelative);
			let a = this.groups;
			a.length > 0 && (e.data.groups = JSON.parse(JSON.stringify(a)));
			let o = this.boundingSphere;
			return o !== null && (e.data.boundingSphere = o.toJSON()), e;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			this.index = null, this.attributes = {}, this.morphAttributes = {}, this.groups = [], this.boundingBox = null, this.boundingSphere = null;
			let t = {};
			this.name = e.name;
			let n = e.index;
			n !== null && this.setIndex(n.clone());
			let r = e.attributes;
			for (let e in r) {
				let n = r[e];
				this.setAttribute(e, n.clone(t));
			}
			let i = e.morphAttributes;
			for (let e in i) {
				let n = [], r = i[e];
				for (let e = 0, i = r.length; e < i; e++) n.push(r[e].clone(t));
				this.morphAttributes[e] = n;
			}
			this.morphTargetsRelative = e.morphTargetsRelative;
			let a = e.groups;
			for (let e = 0, t = a.length; e < t; e++) {
				let t = a[e];
				this.addGroup(t.start, t.count, t.materialIndex);
			}
			let o = e.boundingBox;
			o !== null && (this.boundingBox = o.clone());
			let s = e.boundingSphere;
			return s !== null && (this.boundingSphere = s.clone()), this.drawRange.start = e.drawRange.start, this.drawRange.count = e.drawRange.count, this.userData = e.userData, this._transformed = e._transformed, this;
		}
		dispose() {
			this.dispatchEvent({ type: `dispose` });
		}
	};
	new R$3();
	var xo = new R$3();
	var So = new R$3();
	var Co = new di();
	var wo = class {
		constructor(e = new R$3(1, 0, 0), t = 0) {
			this.isPlane = !0, this.normal = e, this.constant = t;
		}
		set(e, t) {
			return this.normal.copy(e), this.constant = t, this;
		}
		setComponents(e, t, n, r) {
			return this.normal.set(e, t, n), this.constant = r, this;
		}
		setFromNormalAndCoplanarPoint(e, t) {
			return this.normal.copy(e), this.constant = -t.dot(this.normal), this;
		}
		setFromCoplanarPoints(e, t, n) {
			let r = xo.subVectors(n, t).cross(So.subVectors(e, t)).normalize();
			return this.setFromNormalAndCoplanarPoint(r, e), this;
		}
		copy(e) {
			return this.normal.copy(e.normal), this.constant = e.constant, this;
		}
		normalize() {
			let e = 1 / this.normal.length();
			return this.normal.multiplyScalar(e), this.constant *= e, this;
		}
		negate() {
			return this.constant *= -1, this.normal.negate(), this;
		}
		distanceToPoint(e) {
			return this.normal.dot(e) + this.constant;
		}
		distanceToSphere(e) {
			return this.distanceToPoint(e.center) - e.radius;
		}
		projectPoint(e, t) {
			return t.copy(e).addScaledVector(this.normal, -this.distanceToPoint(e));
		}
		intersectLine(e, t, n = !0) {
			let r = e.delta(xo), i = this.normal.dot(r);
			if (i === 0) return this.distanceToPoint(e.start) === 0 ? t.copy(e.start) : null;
			let a = -(e.start.dot(this.normal) + this.constant) / i;
			return n === !0 && (a < 0 || a > 1) ? null : t.copy(e.start).addScaledVector(r, a);
		}
		intersectsLine(e) {
			let t = this.distanceToPoint(e.start), n = this.distanceToPoint(e.end);
			return t < 0 && n > 0 || n < 0 && t > 0;
		}
		intersectsBox(e) {
			return e.intersectsPlane(this);
		}
		intersectsSphere(e) {
			return e.intersectsPlane(this);
		}
		coplanarPoint(e) {
			return e.copy(this.normal).multiplyScalar(-this.constant);
		}
		applyMatrix4(e, t) {
			let n = t || Co.getNormalMatrix(e), r = this.coplanarPoint(xo).applyMatrix4(e), i = this.normal.applyMatrix3(n).normalize();
			return this.constant = -r.dot(i), this;
		}
		translate(e) {
			return this.constant -= e.dot(this.normal), this;
		}
		equals(e) {
			return e.normal.equals(this.normal) && e.constant === this.constant;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		toJSON() {
			return {
				normal: this.normal.toArray(),
				constant: this.constant
			};
		}
		fromJSON(e) {
			return this.normal.fromArray(e.normal), this.constant = e.constant, this;
		}
	};
	var To = 0;
	var Y$3 = class extends Fr {
		constructor() {
			super(), this.isMaterial = !0, Object.defineProperty(this, "id", { value: To++ }), this.uuid = zr(), this.name = ``, this.type = `Material`, this.blending = 1, this.side = 0, this.vertexColors = !1, this.opacity = 1, this.transparent = !1, this.alphaHash = !1, this.blendSrc = 204, this.blendDst = 205, this.blendEquation = 100, this.blendSrcAlpha = null, this.blendDstAlpha = null, this.blendEquationAlpha = null, this.blendColor = new U$3(0, 0, 0), this.blendAlpha = 0, this.depthFunc = 3, this.depthTest = !0, this.depthWrite = !0, this.stencilWriteMask = 255, this.stencilFunc = 519, this.stencilRef = 0, this.stencilFuncMask = 255, this.stencilFail = An, this.stencilZFail = An, this.stencilZPass = An, this.stencilWrite = !1, this.clippingPlanes = null, this.clipIntersection = !1, this.clipShadows = !1, this.shadowSide = null, this.colorWrite = !0, this.precision = null, this.polygonOffset = !1, this.polygonOffsetFactor = 0, this.polygonOffsetUnits = 0, this.dithering = !1, this.alphaToCoverage = !1, this.premultipliedAlpha = !1, this.forceSinglePass = !1, this.allowOverride = !0, this.visible = !0, this.toneMapped = !0, this.userData = {}, this.version = 0, this._alphaTest = 0;
		}
		get alphaTest() {
			return this._alphaTest;
		}
		set alphaTest(e) {
			this._alphaTest > 0 != e > 0 && this.version++, this._alphaTest = e;
		}
		onBeforeRender() {}
		onBeforeCompile() {}
		customProgramCacheKey() {
			return this.onBeforeCompile.toString();
		}
		setValues(e) {
			if (e !== void 0) for (let t in e) {
				let n = e[t];
				if (n === void 0) {
					N$2(`Material: parameter '${t}' has value of undefined.`);
					continue;
				}
				let r = this[t];
				r === void 0 ? N$2(`Material: '${t}' is not a property of THREE.${this.type}.`) : r && r.isColor ? r.set(n) : r && r.isVector2 && n && n.isVector2 || r && r.isEuler && n && n.isEuler || r && r.isVector3 && n && n.isVector3 ? r.copy(n) : this[t] = n;
			}
		}
		toJSON(e) {
			let t = e === void 0 || typeof e == `string`;
			t && (e = {
				textures: {},
				images: {}
			});
			let n = { metadata: {
				version: 4.7,
				type: `Material`,
				generator: `Material.toJSON`
			} };
			n.uuid = this.uuid, n.type = this.type, n.blending = this.blending, n.side = this.side, n.shadowSide = this.shadowSide, n.vertexColors = this.vertexColors, n.opacity = this.opacity, n.transparent = this.transparent, n.blendSrc = this.blendSrc, n.blendDst = this.blendDst, n.blendEquation = this.blendEquation, n.blendSrcAlpha = this.blendSrcAlpha, n.blendDstAlpha = this.blendDstAlpha, n.blendEquationAlpha = this.blendEquationAlpha, n.blendColor = this.blendColor.getHex(), n.blendAlpha = this.blendAlpha, n.depthFunc = this.depthFunc, n.depthTest = this.depthTest, n.depthWrite = this.depthWrite, n.colorWrite = this.colorWrite, n.clipIntersection = this.clipIntersection, n.clipShadows = this.clipShadows, n.stencilWriteMask = this.stencilWriteMask, n.stencilFunc = this.stencilFunc, n.stencilRef = this.stencilRef, n.stencilFuncMask = this.stencilFuncMask, n.stencilFail = this.stencilFail, n.stencilZFail = this.stencilZFail, n.stencilZPass = this.stencilZPass, n.stencilWrite = this.stencilWrite, n.polygonOffset = this.polygonOffset, n.polygonOffsetFactor = this.polygonOffsetFactor, n.polygonOffsetUnits = this.polygonOffsetUnits, n.dithering = this.dithering, n.alphaTest = this.alphaTest, n.alphaHash = this.alphaHash, n.alphaToCoverage = this.alphaToCoverage, n.premultipliedAlpha = this.premultipliedAlpha, n.forceSinglePass = this.forceSinglePass, n.allowOverride = this.allowOverride, n.visible = this.visible, n.toneMapped = this.toneMapped, n.name = this.name, this.color && this.color.isColor && (n.color = this.color.getHex()), this.roughness !== void 0 && (n.roughness = this.roughness), this.metalness !== void 0 && (n.metalness = this.metalness), this.sheen !== void 0 && (n.sheen = this.sheen), this.sheenColor && this.sheenColor.isColor && (n.sheenColor = this.sheenColor.getHex()), this.sheenRoughness !== void 0 && (n.sheenRoughness = this.sheenRoughness), this.emissive && this.emissive.isColor && (n.emissive = this.emissive.getHex()), this.emissiveIntensity !== void 0 && (n.emissiveIntensity = this.emissiveIntensity), this.specular && this.specular.isColor && (n.specular = this.specular.getHex()), this.specularIntensity !== void 0 && (n.specularIntensity = this.specularIntensity), this.specularColor && this.specularColor.isColor && (n.specularColor = this.specularColor.getHex()), this.shininess !== void 0 && (n.shininess = this.shininess), this.clearcoat !== void 0 && (n.clearcoat = this.clearcoat), this.clearcoatRoughness !== void 0 && (n.clearcoatRoughness = this.clearcoatRoughness), this.diffuseRoughness !== void 0 && (n.diffuseRoughness = this.diffuseRoughness), this.diffuseRoughnessMap && this.diffuseRoughnessMap.isTexture && (n.diffuseRoughnessMap = this.diffuseRoughnessMap.toJSON(e).uuid), this.clearcoatMap && this.clearcoatMap.isTexture && (n.clearcoatMap = this.clearcoatMap.toJSON(e).uuid), this.clearcoatRoughnessMap && this.clearcoatRoughnessMap.isTexture && (n.clearcoatRoughnessMap = this.clearcoatRoughnessMap.toJSON(e).uuid), this.clearcoatNormalMap && this.clearcoatNormalMap.isTexture && (n.clearcoatNormalMap = this.clearcoatNormalMap.toJSON(e).uuid, n.clearcoatNormalScale = this.clearcoatNormalScale.toArray()), this.sheenColorMap && this.sheenColorMap.isTexture && (n.sheenColorMap = this.sheenColorMap.toJSON(e).uuid), this.sheenRoughnessMap && this.sheenRoughnessMap.isTexture && (n.sheenRoughnessMap = this.sheenRoughnessMap.toJSON(e).uuid), this.dispersion !== void 0 && (n.dispersion = this.dispersion), this.retroreflectivity !== void 0 && (n.retroreflectivity = this.retroreflectivity), this.iridescence !== void 0 && (n.iridescence = this.iridescence), this.iridescenceIOR !== void 0 && (n.iridescenceIOR = this.iridescenceIOR), this.iridescenceThicknessMinimum !== void 0 && (n.iridescenceThicknessMinimum = this.iridescenceThicknessMinimum), this.iridescenceThicknessMaximum !== void 0 && (n.iridescenceThicknessMaximum = this.iridescenceThicknessMaximum), this.iridescenceMap && this.iridescenceMap.isTexture && (n.iridescenceMap = this.iridescenceMap.toJSON(e).uuid), this.iridescenceThicknessMap && this.iridescenceThicknessMap.isTexture && (n.iridescenceThicknessMap = this.iridescenceThicknessMap.toJSON(e).uuid), this.anisotropy !== void 0 && (n.anisotropy = this.anisotropy), this.anisotropyRotation !== void 0 && (n.anisotropyRotation = this.anisotropyRotation), this.anisotropyMap && this.anisotropyMap.isTexture && (n.anisotropyMap = this.anisotropyMap.toJSON(e).uuid), this.map && this.map.isTexture && (n.map = this.map.toJSON(e).uuid), this.matcap && this.matcap.isTexture && (n.matcap = this.matcap.toJSON(e).uuid), this.alphaMap && this.alphaMap.isTexture && (n.alphaMap = this.alphaMap.toJSON(e).uuid), this.lightMap && this.lightMap.isTexture && (n.lightMap = this.lightMap.toJSON(e).uuid, n.lightMapIntensity = this.lightMapIntensity), this.aoMap && this.aoMap.isTexture && (n.aoMap = this.aoMap.toJSON(e).uuid, n.aoMapIntensity = this.aoMapIntensity), this.bumpMap && this.bumpMap.isTexture && (n.bumpMap = this.bumpMap.toJSON(e).uuid, n.bumpScale = this.bumpScale), this.normalMap && this.normalMap.isTexture && (n.normalMap = this.normalMap.toJSON(e).uuid, n.normalMapType = this.normalMapType, n.normalScale = this.normalScale.toArray()), this.displacementMap && this.displacementMap.isTexture && (n.displacementMap = this.displacementMap.toJSON(e).uuid, n.displacementScale = this.displacementScale, n.displacementBias = this.displacementBias), this.roughnessMap && this.roughnessMap.isTexture && (n.roughnessMap = this.roughnessMap.toJSON(e).uuid), this.metalnessMap && this.metalnessMap.isTexture && (n.metalnessMap = this.metalnessMap.toJSON(e).uuid), this.emissiveMap && this.emissiveMap.isTexture && (n.emissiveMap = this.emissiveMap.toJSON(e).uuid), this.specularMap && this.specularMap.isTexture && (n.specularMap = this.specularMap.toJSON(e).uuid), this.specularIntensityMap && this.specularIntensityMap.isTexture && (n.specularIntensityMap = this.specularIntensityMap.toJSON(e).uuid), this.specularColorMap && this.specularColorMap.isTexture && (n.specularColorMap = this.specularColorMap.toJSON(e).uuid), this.envMap && this.envMap.isTexture && (n.envMap = this.envMap.toJSON(e).uuid, this.combine !== void 0 && (n.combine = this.combine)), this.envMapRotation !== void 0 && (n.envMapRotation = this.envMapRotation.toArray()), this.envMapIntensity !== void 0 && (n.envMapIntensity = this.envMapIntensity), this.reflectivity !== void 0 && (n.reflectivity = this.reflectivity), this.refractionRatio !== void 0 && (n.refractionRatio = this.refractionRatio), this.gradientMap && this.gradientMap.isTexture && (n.gradientMap = this.gradientMap.toJSON(e).uuid), this.transmission !== void 0 && (n.transmission = this.transmission), this.transmissionMap && this.transmissionMap.isTexture && (n.transmissionMap = this.transmissionMap.toJSON(e).uuid), this.thickness !== void 0 && (n.thickness = this.thickness), this.thicknessMap && this.thicknessMap.isTexture && (n.thicknessMap = this.thicknessMap.toJSON(e).uuid), this.attenuationDistance !== void 0 && (n.attenuationDistance = this.attenuationDistance), this.attenuationColor !== void 0 && (n.attenuationColor = this.attenuationColor.getHex()), this.size !== void 0 && (n.size = this.size), this.sizeAttenuation !== void 0 && (n.sizeAttenuation = this.sizeAttenuation), Array.isArray(this.clippingPlanes) && this.clippingPlanes.length > 0 && (n.clippingPlanes = this.clippingPlanes.map((e) => e.toJSON())), this.rotation !== void 0 && (n.rotation = this.rotation), this.depthPacking !== void 0 && (n.depthPacking = this.depthPacking), this.linewidth !== void 0 && (n.linewidth = this.linewidth), this.linecap !== void 0 && (n.linecap = this.linecap), this.linejoin !== void 0 && (n.linejoin = this.linejoin), this.dashSize !== void 0 && (n.dashSize = this.dashSize), this.gapSize !== void 0 && (n.gapSize = this.gapSize), this.scale !== void 0 && (n.scale = this.scale), this.wireframe !== void 0 && (n.wireframe = this.wireframe), this.wireframeLinewidth !== void 0 && (n.wireframeLinewidth = this.wireframeLinewidth), this.wireframeLinecap !== void 0 && (n.wireframeLinecap = this.wireframeLinecap), this.wireframeLinejoin !== void 0 && (n.wireframeLinejoin = this.wireframeLinejoin), this.flatShading !== void 0 && (n.flatShading = this.flatShading), this.fog !== void 0 && (n.fog = this.fog), Object.keys(this.userData).length > 0 && (n.userData = this.userData);
			function r(e) {
				let t = [];
				for (let n in e) {
					let r = e[n];
					delete r.metadata, t.push(r);
				}
				return t;
			}
			if (t) {
				let t = r(e.textures), i = r(e.images);
				t.length > 0 && (n.textures = t), i.length > 0 && (n.images = i);
			}
			return n;
		}
		fromJSON(e, t) {
			if (e.uuid !== void 0 && (this.uuid = e.uuid), e.name !== void 0 && (this.name = e.name), e.color !== void 0 && this.color !== void 0 && this.color.setHex(e.color), e.roughness !== void 0 && (this.roughness = e.roughness), e.metalness !== void 0 && (this.metalness = e.metalness), e.sheen !== void 0 && (this.sheen = e.sheen), e.sheenColor !== void 0 && (this.sheenColor = new U$3().setHex(e.sheenColor)), e.sheenRoughness !== void 0 && (this.sheenRoughness = e.sheenRoughness), e.emissive !== void 0 && this.emissive !== void 0 && this.emissive.setHex(e.emissive), e.specular !== void 0 && this.specular !== void 0 && this.specular.setHex(e.specular), e.specularIntensity !== void 0 && (this.specularIntensity = e.specularIntensity), e.specularColor !== void 0 && this.specularColor !== void 0 && this.specularColor.setHex(e.specularColor), e.shininess !== void 0 && (this.shininess = e.shininess), e.clearcoat !== void 0 && (this.clearcoat = e.clearcoat), e.clearcoatRoughness !== void 0 && (this.clearcoatRoughness = e.clearcoatRoughness), e.diffuseRoughness !== void 0 && (this.diffuseRoughness = e.diffuseRoughness), e.dispersion !== void 0 && (this.dispersion = e.dispersion), e.retroreflectivity !== void 0 && (this.retroreflectivity = e.retroreflectivity), e.iridescence !== void 0 && (this.iridescence = e.iridescence), e.iridescenceIOR !== void 0 && (this.iridescenceIOR = e.iridescenceIOR), e.iridescenceThicknessMinimum !== void 0 && (this.iridescenceThicknessMinimum = e.iridescenceThicknessMinimum), e.iridescenceThicknessMaximum !== void 0 && (this.iridescenceThicknessMaximum = e.iridescenceThicknessMaximum), e.iridescenceThicknessRange !== void 0 && (this.iridescenceThicknessMinimum = e.iridescenceThicknessRange[0], this.iridescenceThicknessMaximum = e.iridescenceThicknessRange[1]), e.transmission !== void 0 && (this.transmission = e.transmission), e.thickness !== void 0 && (this.thickness = e.thickness), e.attenuationDistance !== void 0 && (this.attenuationDistance = e.attenuationDistance === null ? 1 / 0 : e.attenuationDistance), e.attenuationColor !== void 0 && this.attenuationColor !== void 0 && this.attenuationColor.setHex(e.attenuationColor), e.anisotropy !== void 0 && (this.anisotropy = e.anisotropy), e.anisotropyRotation !== void 0 && (this.anisotropyRotation = e.anisotropyRotation), e.fog !== void 0 && (this.fog = e.fog), e.flatShading !== void 0 && (this.flatShading = e.flatShading), e.blending !== void 0 && (this.blending = e.blending), e.combine !== void 0 && (this.combine = e.combine), e.side !== void 0 && (this.side = e.side), e.shadowSide !== void 0 && (this.shadowSide = e.shadowSide), e.opacity !== void 0 && (this.opacity = e.opacity), e.transparent !== void 0 && (this.transparent = e.transparent), e.alphaTest !== void 0 && (this.alphaTest = e.alphaTest), e.alphaHash !== void 0 && (this.alphaHash = e.alphaHash), e.depthFunc !== void 0 && (this.depthFunc = e.depthFunc), e.depthTest !== void 0 && (this.depthTest = e.depthTest), e.depthWrite !== void 0 && (this.depthWrite = e.depthWrite), e.colorWrite !== void 0 && (this.colorWrite = e.colorWrite), e.clippingPlanes !== void 0 && (this.clippingPlanes = e.clippingPlanes.map((e) => new wo().fromJSON(e))), e.clipIntersection !== void 0 && (this.clipIntersection = e.clipIntersection), e.clipShadows !== void 0 && (this.clipShadows = e.clipShadows), e.depthPacking !== void 0 && (this.depthPacking = e.depthPacking), e.blendSrc !== void 0 && (this.blendSrc = e.blendSrc), e.blendDst !== void 0 && (this.blendDst = e.blendDst), e.blendEquation !== void 0 && (this.blendEquation = e.blendEquation), e.blendSrcAlpha !== void 0 && (this.blendSrcAlpha = e.blendSrcAlpha), e.blendDstAlpha !== void 0 && (this.blendDstAlpha = e.blendDstAlpha), e.blendEquationAlpha !== void 0 && (this.blendEquationAlpha = e.blendEquationAlpha), e.blendColor !== void 0 && this.blendColor !== void 0 && this.blendColor.setHex(e.blendColor), e.blendAlpha !== void 0 && (this.blendAlpha = e.blendAlpha), e.stencilWriteMask !== void 0 && (this.stencilWriteMask = e.stencilWriteMask), e.stencilFunc !== void 0 && (this.stencilFunc = e.stencilFunc), e.stencilRef !== void 0 && (this.stencilRef = e.stencilRef), e.stencilFuncMask !== void 0 && (this.stencilFuncMask = e.stencilFuncMask), e.stencilFail !== void 0 && (this.stencilFail = e.stencilFail), e.stencilZFail !== void 0 && (this.stencilZFail = e.stencilZFail), e.stencilZPass !== void 0 && (this.stencilZPass = e.stencilZPass), e.stencilWrite !== void 0 && (this.stencilWrite = e.stencilWrite), e.wireframe !== void 0 && (this.wireframe = e.wireframe), e.wireframeLinewidth !== void 0 && (this.wireframeLinewidth = e.wireframeLinewidth), e.wireframeLinecap !== void 0 && (this.wireframeLinecap = e.wireframeLinecap), e.wireframeLinejoin !== void 0 && (this.wireframeLinejoin = e.wireframeLinejoin), e.rotation !== void 0 && (this.rotation = e.rotation), e.linewidth !== void 0 && (this.linewidth = e.linewidth), e.linecap !== void 0 && (this.linecap = e.linecap), e.linejoin !== void 0 && (this.linejoin = e.linejoin), e.dashSize !== void 0 && (this.dashSize = e.dashSize), e.gapSize !== void 0 && (this.gapSize = e.gapSize), e.scale !== void 0 && (this.scale = e.scale), e.polygonOffset !== void 0 && (this.polygonOffset = e.polygonOffset), e.polygonOffsetFactor !== void 0 && (this.polygonOffsetFactor = e.polygonOffsetFactor), e.polygonOffsetUnits !== void 0 && (this.polygonOffsetUnits = e.polygonOffsetUnits), e.dithering !== void 0 && (this.dithering = e.dithering), e.alphaToCoverage !== void 0 && (this.alphaToCoverage = e.alphaToCoverage), e.premultipliedAlpha !== void 0 && (this.premultipliedAlpha = e.premultipliedAlpha), e.forceSinglePass !== void 0 && (this.forceSinglePass = e.forceSinglePass), e.allowOverride !== void 0 && (this.allowOverride = e.allowOverride), e.visible !== void 0 && (this.visible = e.visible), e.toneMapped !== void 0 && (this.toneMapped = e.toneMapped), e.userData !== void 0 && (this.userData = e.userData), e.vertexColors !== void 0 && (this.vertexColors = typeof e.vertexColors == `number` ? e.vertexColors > 0 : e.vertexColors), e.size !== void 0 && (this.size = e.size), e.sizeAttenuation !== void 0 && (this.sizeAttenuation = e.sizeAttenuation), e.map !== void 0 && (this.map = t[e.map] || null), e.matcap !== void 0 && (this.matcap = t[e.matcap] || null), e.alphaMap !== void 0 && (this.alphaMap = t[e.alphaMap] || null), e.bumpMap !== void 0 && (this.bumpMap = t[e.bumpMap] || null), e.bumpScale !== void 0 && (this.bumpScale = e.bumpScale), e.normalMap !== void 0 && (this.normalMap = t[e.normalMap] || null), e.normalMapType !== void 0 && (this.normalMapType = e.normalMapType), e.normalScale !== void 0) {
				let t = e.normalScale;
				Array.isArray(t) === !1 && (t = [t, t]), this.normalScale = new L$2().fromArray(t);
			}
			return e.displacementMap !== void 0 && (this.displacementMap = t[e.displacementMap] || null), e.displacementScale !== void 0 && (this.displacementScale = e.displacementScale), e.displacementBias !== void 0 && (this.displacementBias = e.displacementBias), e.roughnessMap !== void 0 && (this.roughnessMap = t[e.roughnessMap] || null), e.metalnessMap !== void 0 && (this.metalnessMap = t[e.metalnessMap] || null), e.emissiveMap !== void 0 && (this.emissiveMap = t[e.emissiveMap] || null), e.emissiveIntensity !== void 0 && (this.emissiveIntensity = e.emissiveIntensity), e.specularMap !== void 0 && (this.specularMap = t[e.specularMap] || null), e.specularIntensityMap !== void 0 && (this.specularIntensityMap = t[e.specularIntensityMap] || null), e.specularColorMap !== void 0 && (this.specularColorMap = t[e.specularColorMap] || null), e.envMap !== void 0 && (this.envMap = t[e.envMap] || null), e.envMapRotation !== void 0 && this.envMapRotation.fromArray(e.envMapRotation), e.envMapIntensity !== void 0 && (this.envMapIntensity = e.envMapIntensity), e.reflectivity !== void 0 && (this.reflectivity = e.reflectivity), e.refractionRatio !== void 0 && (this.refractionRatio = e.refractionRatio), e.lightMap !== void 0 && (this.lightMap = t[e.lightMap] || null), e.lightMapIntensity !== void 0 && (this.lightMapIntensity = e.lightMapIntensity), e.aoMap !== void 0 && (this.aoMap = t[e.aoMap] || null), e.aoMapIntensity !== void 0 && (this.aoMapIntensity = e.aoMapIntensity), e.gradientMap !== void 0 && (this.gradientMap = t[e.gradientMap] || null), e.clearcoatMap !== void 0 && (this.clearcoatMap = t[e.clearcoatMap] || null), e.clearcoatRoughnessMap !== void 0 && (this.clearcoatRoughnessMap = t[e.clearcoatRoughnessMap] || null), e.clearcoatNormalMap !== void 0 && (this.clearcoatNormalMap = t[e.clearcoatNormalMap] || null), e.clearcoatNormalScale !== void 0 && (this.clearcoatNormalScale = new L$2().fromArray(e.clearcoatNormalScale)), e.diffuseRoughnessMap !== void 0 && (this.diffuseRoughnessMap = t[e.diffuseRoughnessMap] || null), e.iridescenceMap !== void 0 && (this.iridescenceMap = t[e.iridescenceMap] || null), e.iridescenceThicknessMap !== void 0 && (this.iridescenceThicknessMap = t[e.iridescenceThicknessMap] || null), e.transmissionMap !== void 0 && (this.transmissionMap = t[e.transmissionMap] || null), e.thicknessMap !== void 0 && (this.thicknessMap = t[e.thicknessMap] || null), e.anisotropyMap !== void 0 && (this.anisotropyMap = t[e.anisotropyMap] || null), e.sheenColorMap !== void 0 && (this.sheenColorMap = t[e.sheenColorMap] || null), e.sheenRoughnessMap !== void 0 && (this.sheenRoughnessMap = t[e.sheenRoughnessMap] || null), this;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			this.name = e.name, this.blending = e.blending, this.side = e.side, this.vertexColors = e.vertexColors, this.opacity = e.opacity, this.transparent = e.transparent, this.blendSrc = e.blendSrc, this.blendDst = e.blendDst, this.blendEquation = e.blendEquation, this.blendSrcAlpha = e.blendSrcAlpha, this.blendDstAlpha = e.blendDstAlpha, this.blendEquationAlpha = e.blendEquationAlpha, this.blendColor.copy(e.blendColor), this.blendAlpha = e.blendAlpha, this.depthFunc = e.depthFunc, this.depthTest = e.depthTest, this.depthWrite = e.depthWrite, this.stencilWriteMask = e.stencilWriteMask, this.stencilFunc = e.stencilFunc, this.stencilRef = e.stencilRef, this.stencilFuncMask = e.stencilFuncMask, this.stencilFail = e.stencilFail, this.stencilZFail = e.stencilZFail, this.stencilZPass = e.stencilZPass, this.stencilWrite = e.stencilWrite;
			let t = e.clippingPlanes, n = null;
			if (t !== null) {
				let e = t.length;
				n = Array(e);
				for (let r = 0; r !== e; ++r) n[r] = t[r].clone();
			}
			return this.clippingPlanes = n, this.clipIntersection = e.clipIntersection, this.clipShadows = e.clipShadows, this.shadowSide = e.shadowSide, this.colorWrite = e.colorWrite, this.precision = e.precision, this.polygonOffset = e.polygonOffset, this.polygonOffsetFactor = e.polygonOffsetFactor, this.polygonOffsetUnits = e.polygonOffsetUnits, this.dithering = e.dithering, this.alphaTest = e.alphaTest, this.alphaHash = e.alphaHash, this.alphaToCoverage = e.alphaToCoverage, this.premultipliedAlpha = e.premultipliedAlpha, this.forceSinglePass = e.forceSinglePass, this.allowOverride = e.allowOverride, this.visible = e.visible, this.toneMapped = e.toneMapped, this.userData = JSON.parse(JSON.stringify(e.userData)), this;
		}
		dispose() {
			this.dispatchEvent({ type: `dispose` });
		}
		set needsUpdate(e) {
			e === !0 && this.version++;
		}
	};
	new R$3();
	new R$3();
	new R$3();
	new L$2();
	new L$2();
	new V$5();
	new R$3();
	new R$3();
	new R$3();
	new L$2();
	new L$2();
	new L$2();
	new R$3();
	new R$3();
	var Go = new R$3();
	var Ko = new R$3();
	var qo = new R$3();
	var Jo = new R$3();
	var Yo = class {
		constructor(e = new R$3(), t = new R$3(0, 0, -1)) {
			this.origin = e, this.direction = t;
		}
		set(e, t) {
			return this.origin.copy(e), this.direction.copy(t), this;
		}
		copy(e) {
			return this.origin.copy(e.origin), this.direction.copy(e.direction), this;
		}
		at(e, t) {
			return t.copy(this.origin).addScaledVector(this.direction, e);
		}
		lookAt(e) {
			return this.direction.copy(e).sub(this.origin).normalize(), this;
		}
		recast(e) {
			return this.origin.copy(this.at(e, Go)), this;
		}
		closestPointToPoint(e, t) {
			t.subVectors(e, this.origin);
			let n = t.dot(this.direction);
			return n < 0 ? t.copy(this.origin) : t.copy(this.origin).addScaledVector(this.direction, n);
		}
		distanceToPoint(e) {
			return Math.sqrt(this.distanceSqToPoint(e));
		}
		distanceSqToPoint(e) {
			let t = Go.subVectors(e, this.origin).dot(this.direction);
			return t < 0 ? this.origin.distanceToSquared(e) : (Go.copy(this.origin).addScaledVector(this.direction, t), Go.distanceToSquared(e));
		}
		distanceSqToSegment(e, t, n, r) {
			Ko.copy(e).add(t).multiplyScalar(.5), qo.copy(t).sub(e).normalize(), Jo.copy(this.origin).sub(Ko);
			let i = e.distanceTo(t) * .5, a = -this.direction.dot(qo), o = Jo.dot(this.direction), s = -Jo.dot(qo), c = Jo.lengthSq(), l = Math.abs(1 - a * a), u, d, f, p;
			if (l > 0) {
				if (u = a * s - o, d = a * o - s, p = i * l, u >= 0) {
					if (d >= -p) {
						if (d <= p) {
							let e = 1 / l;
							u *= e, d *= e, f = u * (u + a * d + 2 * o) + d * (a * u + d + 2 * s) + c;
						} else d = i, u = Math.max(0, -(a * d + o)), f = -u * u + d * (d + 2 * s) + c;
					} else d = -i, u = Math.max(0, -(a * d + o)), f = -u * u + d * (d + 2 * s) + c;
				} else d <= -p ? (u = Math.max(0, -(-a * i + o)), d = u > 0 ? -i : Math.min(Math.max(-i, -s), i), f = -u * u + d * (d + 2 * s) + c) : d <= p ? (u = 0, d = Math.min(Math.max(-i, -s), i), f = d * (d + 2 * s) + c) : (u = Math.max(0, -(a * i + o)), d = u > 0 ? i : Math.min(Math.max(-i, -s), i), f = -u * u + d * (d + 2 * s) + c);
			} else d = a > 0 ? -i : i, u = Math.max(0, -(a * d + o)), f = -u * u + d * (d + 2 * s) + c;
			return n && n.copy(this.origin).addScaledVector(this.direction, u), r && r.copy(Ko).addScaledVector(qo, d), f;
		}
		intersectSphere(e, t) {
			if (e.radius < 0) return null;
			Go.subVectors(e.center, this.origin);
			let n = Go.dot(this.direction), r = Go.dot(Go) - n * n, i = e.radius * e.radius;
			if (r > i) return null;
			let a = Math.sqrt(i - r), o = n - a, s = n + a;
			return s < 0 ? null : o < 0 ? this.at(s, t) : this.at(o, t);
		}
		intersectsSphere(e) {
			return e.radius < 0 ? !1 : this.distanceSqToPoint(e.center) <= e.radius * e.radius;
		}
		distanceToPlane(e) {
			let t = e.normal.dot(this.direction);
			if (t === 0) return e.distanceToPoint(this.origin) === 0 ? 0 : null;
			let n = -(this.origin.dot(e.normal) + e.constant) / t;
			return n >= 0 ? n : null;
		}
		intersectPlane(e, t) {
			let n = this.distanceToPlane(e);
			return n === null ? null : this.at(n, t);
		}
		intersectsPlane(e) {
			let t = e.distanceToPoint(this.origin);
			return t === 0 || e.normal.dot(this.direction) * t < 0;
		}
		intersectBox(e, t) {
			let n, r, i, a, o, s, c = 1 / this.direction.x, l = 1 / this.direction.y, u = 1 / this.direction.z, d = this.origin;
			return c >= 0 ? (n = (e.min.x - d.x) * c, r = (e.max.x - d.x) * c) : (n = (e.max.x - d.x) * c, r = (e.min.x - d.x) * c), l >= 0 ? (i = (e.min.y - d.y) * l, a = (e.max.y - d.y) * l) : (i = (e.max.y - d.y) * l, a = (e.min.y - d.y) * l), n > a || i > r || ((i > n || isNaN(n)) && (n = i), (a < r || isNaN(r)) && (r = a), u >= 0 ? (o = (e.min.z - d.z) * u, s = (e.max.z - d.z) * u) : (o = (e.max.z - d.z) * u, s = (e.min.z - d.z) * u), n > s || o > r) || ((o > n || n !== n) && (n = o), (s < r || r !== r) && (r = s), r < 0) ? null : this.at(n >= 0 ? n : r, t);
		}
		intersectsBox(e) {
			return this.intersectBox(e, Go) !== null;
		}
		intersectTriangle(e, t, n, r, i) {
			let a = this.origin, o = this.direction, s = o.x, c = o.y, l = o.z, u = e.x - a.x, d = e.y - a.y, f = e.z - a.z, p = t.x - a.x, m = t.y - a.y, h = t.z - a.z, g = n.x - a.x, _ = n.y - a.y, v = n.z - a.z, y = Math.abs(s), b = Math.abs(c), x = Math.abs(l), S, C, w, T, E, D, O, k, A, j, ee, M;
			if (y >= b && y >= x ? (w = s, D = u, A = p, M = g, s >= 0 ? (S = c, C = l, T = d, E = f, O = m, k = h, j = _, ee = v) : (S = l, C = c, T = f, E = d, O = h, k = m, j = v, ee = _)) : b >= x ? (w = c, D = d, A = m, M = _, c >= 0 ? (S = l, C = s, T = f, E = u, O = h, k = p, j = v, ee = g) : (S = s, C = l, T = u, E = f, O = p, k = h, j = g, ee = v)) : (w = l, D = f, A = h, M = v, l >= 0 ? (S = s, C = c, T = u, E = d, O = p, k = m, j = g, ee = _) : (S = c, C = s, T = d, E = u, O = m, k = p, j = _, ee = g)), w === 0) return null;
			let te = S / w, ne = C / w, re = 1 / w, ie = T - te * D, ae = E - ne * D, oe = O - te * A, se = k - ne * A, ce = j - te * M, le = ee - ne * M, ue = ce * se - le * oe, de = ie * le - ae * ce, fe = oe * ae - se * ie;
			if (r) {
				if (ue < 0 || de < 0 || fe < 0) return null;
			} else if ((ue < 0 || de < 0 || fe < 0) && (ue > 0 || de > 0 || fe > 0)) return null;
			let pe = ue + de + fe;
			if (pe === 0) return null;
			let me = re * (ue * D + de * A + fe * M);
			return (pe > 0 ? me < 0 : me > 0) ? null : this.at(me / pe, i);
		}
		applyMatrix4(e) {
			return this.origin.applyMatrix4(e), this.direction.transformDirection(e), this;
		}
		equals(e) {
			return e.origin.equals(this.origin) && e.direction.equals(this.direction);
		}
		clone() {
			return new this.constructor().copy(this);
		}
	};
	var Xo = class extends Y$3 {
		constructor(e) {
			super(), this.isMeshBasicMaterial = !0, this.type = `MeshBasicMaterial`, this.color = new U$3(16777215), this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.specularMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Hi(), this.combine = 0, this.reflectivity = 1, this.refractionRatio = .98, this.wireframe = !1, this.wireframeLinewidth = 1, this.wireframeLinecap = `round`, this.wireframeLinejoin = `round`, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.color.copy(e.color), this.map = e.map, this.lightMap = e.lightMap, this.lightMapIntensity = e.lightMapIntensity, this.aoMap = e.aoMap, this.aoMapIntensity = e.aoMapIntensity, this.specularMap = e.specularMap, this.alphaMap = e.alphaMap, this.envMap = e.envMap, this.envMapRotation.copy(e.envMapRotation), this.combine = e.combine, this.reflectivity = e.reflectivity, this.refractionRatio = e.refractionRatio, this.wireframe = e.wireframe, this.wireframeLinewidth = e.wireframeLinewidth, this.wireframeLinecap = e.wireframeLinecap, this.wireframeLinejoin = e.wireframeLinejoin, this.fog = e.fog, this;
		}
	};
	var Zo = new V$5();
	var Qo = new Yo();
	var $o = new q$3();
	var es = new R$3();
	var ts = new R$3();
	var ns = new R$3();
	var rs = new R$3();
	var is = new R$3();
	var as = new R$3();
	var os = new R$3();
	var ss = new L$2();
	var cs = new L$2();
	var ls = new L$2();
	var us = new B$5();
	var ds = new B$5();
	var fs = new R$3();
	var ps = new R$3();
	var ms = class extends H$4 {
		constructor(e = new J$3(), t = new Xo()) {
			super(), this.isMesh = !0, this.type = `Mesh`, this.geometry = e, this.material = t, this.morphTargetDictionary = void 0, this.morphTargetInfluences = void 0, this.count = 1, this.updateMorphTargets();
		}
		copy(e, t) {
			return super.copy(e, t), this.morphTargetInfluences = e.morphTargetInfluences === void 0 ? void 0 : e.morphTargetInfluences.slice(), this.morphTargetDictionary = e.morphTargetDictionary === void 0 ? void 0 : Object.assign({}, e.morphTargetDictionary), this.material = Array.isArray(e.material) ? e.material.slice() : e.material, this.geometry = e.geometry, this.count = e.count, this;
		}
		updateMorphTargets() {
			let e = this.geometry.morphAttributes, t = Object.keys(e);
			if (t.length > 0) {
				let n = e[t[0]];
				if (n !== void 0) {
					this.morphTargetInfluences = [], this.morphTargetDictionary = {};
					for (let e = 0, t = n.length; e < t; e++) {
						let t = n[e].name || String(e);
						this.morphTargetInfluences.push(0), this.morphTargetDictionary[t] = e;
					}
				}
			}
		}
		getVertexPosition(e, t) {
			return this.getVertexAttribute(`position`, e, t);
		}
		getVertexAttribute(e, t, n) {
			let r = this.geometry, i = r.attributes[e], a = r.morphAttributes[e], o = r.morphTargetsRelative;
			n.fromBufferAttribute(i, t);
			let s = this.morphTargetInfluences;
			if (a && s) {
				ds.setScalar(0);
				for (let e = 0, r = a.length; e < r; e++) {
					let r = s[e];
					r !== 0 && (us.fromBufferAttribute(a[e], t), o ? ds.addScaledVector(us, r) : ds.addScaledVector(us.sub(n), r));
				}
				n.add(ds);
			}
			return n;
		}
		intersectsFrustum(e) {
			return e.intersectsObject(this);
		}
		raycast(e, t) {
			let n = this.geometry, r = this.material, i = this.matrixWorld;
			r !== void 0 && (n.boundingSphere === null && n.computeBoundingSphere(), $o.copy(n.boundingSphere), $o.applyMatrix4(i), Qo.copy(e.ray).recast(e.near), $o.containsPoint(Qo.origin) === !1 && (Qo.intersectSphere($o, es) === null || Qo.origin.distanceToSquared(es) > (e.far - e.near) ** 2) || (Zo.copy(i).invert(), Qo.copy(e.ray).applyMatrix4(Zo), (n.boundingBox === null || Qo.intersectsBox(n.boundingBox) !== !1) && this._computeIntersections(e, t, Qo)));
		}
		_computeIntersections(e, t, n) {
			let r, i = this.geometry, a = this.material, o = i.index, s = i.attributes.position, c = i.attributes.uv, l = i.attributes.uv1, u = i.attributes.normal, d = i.groups, f = i.drawRange;
			if (o !== null) {
				if (Array.isArray(a)) for (let i = 0, s = d.length; i < s; i++) {
					let s = d[i], p = a[s.materialIndex], m = Math.max(s.start, f.start), h = Math.min(o.count, Math.min(s.start + s.count, f.start + f.count));
					for (let i = m, a = h; i < a; i += 3) {
						let a = o.getX(i), d = o.getX(i + 1), f = o.getX(i + 2);
						r = gs(this, p, e, n, c, l, u, a, d, f), r && (r.faceIndex = Math.floor(i / 3), r.face.materialIndex = s.materialIndex, t.push(r));
					}
				}
				else {
					let i = Math.max(0, f.start), s = Math.min(o.count, f.start + f.count);
					for (let d = i, f = s; d < f; d += 3) {
						let i = o.getX(d), s = o.getX(d + 1), f = o.getX(d + 2);
						r = gs(this, a, e, n, c, l, u, i, s, f), r && (r.faceIndex = Math.floor(d / 3), t.push(r));
					}
				}
			} else if (s !== void 0) {
				if (Array.isArray(a)) for (let i = 0, o = d.length; i < o; i++) {
					let o = d[i], p = a[o.materialIndex], m = Math.max(o.start, f.start), h = Math.min(s.count, Math.min(o.start + o.count, f.start + f.count));
					for (let i = m, a = h; i < a; i += 3) {
						let a = i, s = i + 1, d = i + 2;
						r = gs(this, p, e, n, c, l, u, a, s, d), r && (r.faceIndex = Math.floor(i / 3), r.face.materialIndex = o.materialIndex, t.push(r));
					}
				}
				else {
					let i = Math.max(0, f.start), o = Math.min(s.count, f.start + f.count);
					for (let s = i, d = o; s < d; s += 3) {
						let i = s, o = s + 1, d = s + 2;
						r = gs(this, a, e, n, c, l, u, i, o, d), r && (r.faceIndex = Math.floor(s / 3), t.push(r));
					}
				}
			}
		}
	};
	function hs(e, t, n, r, i, a, o, s) {
		let c;
		if (c = t.side === 1 ? r.intersectTriangle(o, a, i, !0, s) : r.intersectTriangle(i, a, o, t.side === 0, s), c === null) return null;
		ps.copy(s), ps.applyMatrix4(e.matrixWorld);
		let l = n.ray.origin.distanceTo(ps);
		return l < n.near || l > n.far ? null : {
			distance: l,
			point: ps.clone(),
			object: e
		};
	}
	function gs(e, t, n, r, i, a, o, s, c, l) {
		e.getVertexAttribute(`position`, s, ts), e.getVertexAttribute(`position`, c, ns), e.getVertexAttribute(`position`, l, rs);
		let u = hs(e, t, n, r, ts, ns, rs, fs);
		if (u) {
			let t = new R$3();
			ja.getBarycoord(fs, ts, ns, rs, t), i && (e.getVertexAttribute(`uv`, s, ss), e.getVertexAttribute(`uv`, c, cs), e.getVertexAttribute(`uv`, l, ls), u.uv = new L$2().addScaledVector(ss, t.x).addScaledVector(cs, t.y).addScaledVector(ls, t.z)), a && (e.getVertexAttribute(`uv1`, s, ss), e.getVertexAttribute(`uv1`, c, cs), e.getVertexAttribute(`uv1`, l, ls), u.uv1 = new L$2().addScaledVector(ss, t.x).addScaledVector(cs, t.y).addScaledVector(ls, t.z)), o && (e.getVertexAttribute(`normal`, s, is), e.getVertexAttribute(`normal`, c, as), e.getVertexAttribute(`normal`, l, os), u.normal = new R$3().addScaledVector(is, t.x).addScaledVector(as, t.y).addScaledVector(os, t.z), u.normal.dot(r.direction) > 0 && u.normal.multiplyScalar(-1));
			let n = {
				a: s,
				b: c,
				c: l,
				normal: new R$3(),
				materialIndex: 0
			};
			ja.getNormal(ts, ns, rs, n.normal), u.face = n, u.barycoord = t;
		}
		return u;
	}
	var _s = new B$5();
	var vs = new B$5();
	var ys = new B$5();
	var bs = new B$5();
	var xs = new B$5();
	var Ss = new R$3();
	var Cs = new q$3();
	var ws = new V$5();
	var Ts = new Yo();
	var Es = class extends ms {
		constructor(e, t) {
			super(e, t), this.isSkinnedMesh = !0, this.type = `SkinnedMesh`, this.bindMode = De$1, this.bindMatrix = new V$5(), this.bindMatrixInverse = new V$5(), this.boundingBox = null, this.boundingSphere = null;
		}
		computeBoundingBox() {
			let e = this.geometry;
			this.boundingBox === null && (this.boundingBox = new Ma()), this.boundingBox.makeEmpty();
			let t = e.getAttribute(`position`);
			for (let e = 0; e < t.count; e++) this.getVertexPosition(e, Ss), this.boundingBox.expandByPoint(Ss);
		}
		computeBoundingSphere() {
			let e = this.geometry;
			this.boundingSphere === null && (this.boundingSphere = new q$3()), this.boundingSphere.makeEmpty();
			let t = e.getAttribute(`position`);
			for (let e = 0; e < t.count; e++) this.getVertexPosition(e, Ss), this.boundingSphere.expandByPoint(Ss);
		}
		copy(e, t) {
			return super.copy(e, t), this.bindMode = e.bindMode, this.bindMatrix.copy(e.bindMatrix), this.bindMatrixInverse.copy(e.bindMatrixInverse), this.skeleton = e.skeleton, this.boundingBox = e.boundingBox === null ? null : e.boundingBox.clone(), this.boundingSphere = e.boundingSphere === null ? null : e.boundingSphere.clone(), this;
		}
		raycast(e, t) {
			let n = this.material, r = this.matrixWorld;
			n !== void 0 && (this.boundingSphere === null && this.computeBoundingSphere(), Cs.copy(this.boundingSphere), Cs.applyMatrix4(r), e.ray.intersectsSphere(Cs) !== !1 && (ws.copy(r).invert(), Ts.copy(e.ray).applyMatrix4(ws), (this.boundingBox === null || Ts.intersectsBox(this.boundingBox) !== !1) && this._computeIntersections(e, t, Ts)));
		}
		getVertexAttribute(e, t, n) {
			return super.getVertexAttribute(e, t, n), e === `position` ? this.applyBoneTransform(t, n) : (e === `normal` || e === `tangent`) && (xs.set(n.x, n.y, n.z, 0), this.applyBoneTransform(t, xs), n.x = xs.x, n.y = xs.y, n.z = xs.z), n;
		}
		bind(e, t) {
			this.skeleton = e, t === void 0 && (this.updateMatrixWorld(!0), this.skeleton.calculateInverses(), t = this.matrixWorld), this.bindMatrix.copy(t), this.bindMatrixInverse.copy(t).invert();
		}
		pose() {
			this.skeleton.pose();
		}
		normalizeSkinWeights() {
			let e = new B$5(), t = this.geometry.attributes.skinWeight;
			for (let n = 0, r = t.count; n < r; n++) {
				e.fromBufferAttribute(t, n);
				let r = 1 / e.manhattanLength();
				r === 1 / 0 ? e.set(1, 0, 0, 0) : e.multiplyScalar(r), t.setXYZW(n, e.x, e.y, e.z, e.w);
			}
		}
		updateMatrixWorld(e) {
			super.updateMatrixWorld(e), this.bindMode === "attached" ? this.bindMatrixInverse.copy(this.matrixWorld).invert() : this.bindMode === "detached" ? this.bindMatrixInverse.copy(this.bindMatrix).invert() : N$2(`SkinnedMesh: Unrecognized bindMode: ` + this.bindMode);
		}
		applyBoneTransform(e, t) {
			let n = this.skeleton, r = this.geometry;
			vs.fromBufferAttribute(r.attributes.skinIndex, e), ys.fromBufferAttribute(r.attributes.skinWeight, e), t.isVector4 ? (_s.copy(t), t.set(0, 0, 0, 0)) : (_s.set(t.x, t.y, t.z, 1), t.set(0, 0, 0)), _s.applyMatrix4(this.bindMatrix);
			for (let e = 0; e < 4; e++) {
				let r = ys.getComponent(e);
				if (r !== 0) {
					let i = vs.getComponent(e);
					bs.copy(_s).applyMatrix4(n.boneInverses[i]).applyMatrix4(n.bones[i].matrixWorld), t.addScaledVector(bs, r);
				}
			}
			return t.isVector4 && (t.w = _s.w), t.applyMatrix4(this.bindMatrixInverse);
		}
	};
	var Ds = class extends H$4 {
		constructor() {
			super(), this.isBone = !0, this.type = `Bone`;
		}
	};
	var Os = class extends z$4 {
		constructor(e = null, t = 1, n = 1, r, i, a, o, s, c = Le$1, l = Le$1, u, d) {
			super(null, a, o, s, c, l, r, i, u, d), this.isDataTexture = !0, this.image = {
				data: e,
				width: t,
				height: n
			}, this.generateMipmaps = !1, this.flipY = !1, this.unpackAlignment = 1;
		}
	};
	var ks = new V$5();
	var As = new V$5();
	var js = class js {
		constructor(e = [], t = []) {
			this.uuid = zr(), this.bones = e.slice(0), this.boneInverses = t, this.boneMatrices = null, this.previousBoneMatrices = null, this.boneTexture = null, this.previousBoneTexture = null, this.init();
		}
		init() {
			let e = this.bones, t = this.boneInverses;
			if (this.boneMatrices = new Float32Array(e.length * 16), t.length === 0) this.calculateInverses();
			else if (e.length !== t.length) {
				N$2(`Skeleton: Number of inverse bone matrices does not match amount of bones.`), this.boneInverses = [];
				for (let e = 0, t = this.bones.length; e < t; e++) this.boneInverses.push(new V$5());
			}
		}
		calculateInverses() {
			this.boneInverses.length = 0;
			for (let e = 0, t = this.bones.length; e < t; e++) {
				let t = new V$5();
				this.bones[e] && t.copy(this.bones[e].matrixWorld).invert(), this.boneInverses.push(t);
			}
		}
		pose() {
			for (let e = 0, t = this.bones.length; e < t; e++) {
				let t = this.bones[e];
				t && t.matrixWorld.copy(this.boneInverses[e]).invert();
			}
			for (let e = 0, t = this.bones.length; e < t; e++) {
				let t = this.bones[e];
				t && (t.parent && t.parent.isBone ? (t.matrix.copy(t.parent.matrixWorld).invert(), t.matrix.multiply(t.matrixWorld)) : t.matrix.copy(t.matrixWorld), t.matrix.decompose(t.position, t.quaternion, t.scale));
			}
		}
		update() {
			let e = this.bones, t = this.boneInverses, n = this.boneMatrices, r = this.boneTexture;
			for (let r = 0, i = e.length; r < i; r++) {
				let i = e[r] ? e[r].matrixWorld : As;
				ks.multiplyMatrices(i, t[r]), ks.toArray(n, r * 16);
			}
			r !== null && (r.needsUpdate = !0);
		}
		clone() {
			return new js(this.bones, this.boneInverses);
		}
		computeBoneTexture() {
			let e = Math.sqrt(this.bones.length * 4);
			e = Math.ceil(e / 4) * 4, e = Math.max(e, 4);
			let t = new Float32Array(e * e * 4);
			t.set(this.boneMatrices);
			let n = new Os(t, e, e, ct, $e$1);
			return n.needsUpdate = !0, this.boneMatrices = t, this.boneTexture = n, this;
		}
		getBoneByName(e) {
			for (let t = 0, n = this.bones.length; t < n; t++) {
				let n = this.bones[t];
				if (n.name === e) return n;
			}
		}
		dispose() {
			this.boneTexture !== null && (this.boneTexture.dispose(), this.boneTexture = null), this.previousBoneTexture !== null && (this.previousBoneTexture.dispose(), this.previousBoneTexture = null);
		}
		fromJSON(e, t) {
			this.uuid = e.uuid;
			for (let n = 0, r = e.bones.length; n < r; n++) {
				let r = e.bones[n], i = t[r];
				i === void 0 && (N$2(`Skeleton: No bone found with UUID:`, r), i = new Ds()), this.bones.push(i), this.boneInverses.push(new V$5().fromArray(e.boneInverses[n]));
			}
			return this.init(), this;
		}
		toJSON() {
			let e = {
				metadata: {
					version: 4.7,
					type: `Skeleton`,
					generator: `Skeleton.toJSON`
				},
				bones: [],
				boneInverses: []
			};
			e.uuid = this.uuid;
			let t = this.bones, n = this.boneInverses;
			for (let r = 0, i = t.length; r < i; r++) {
				let i = t[r];
				e.bones.push(i.uuid);
				let a = n[r];
				e.boneInverses.push(a.toArray());
			}
			return e;
		}
	};
	new V$5();
	new V$5();
	new Ma();
	new V$5();
	new ms();
	new q$3();
	var Vs = new q$3();
	var Hs = new L$2(.5, .5);
	var Us = new R$3();
	var Ws = class {
		constructor(e = new wo(), t = new wo(), n = new wo(), r = new wo(), i = new wo(), a = new wo()) {
			this.planes = [
				e,
				t,
				n,
				r,
				i,
				a
			];
		}
		set(e, t, n, r, i, a) {
			let o = this.planes;
			return o[0].copy(e), o[1].copy(t), o[2].copy(n), o[3].copy(r), o[4].copy(i), o[5].copy(a), this;
		}
		copy(e) {
			let t = this.planes;
			for (let n = 0; n < 6; n++) t[n].copy(e.planes[n]);
			return this;
		}
		setFromProjectionMatrix(e, t = ur, n = !1) {
			let r = this.planes, i = e.elements, a = i[0], o = i[1], s = i[2], c = i[3], l = i[4], u = i[5], d = i[6], f = i[7], p = i[8], m = i[9], h = i[10], g = i[11], _ = i[12], v = i[13], y = i[14], b = i[15];
			if (r[0].setComponents(c - a, f - l, g - p, b - _).normalize(), r[1].setComponents(c + a, f + l, g + p, b + _).normalize(), r[2].setComponents(c + o, f + u, g + m, b + v).normalize(), r[3].setComponents(c - o, f - u, g - m, b - v).normalize(), n) r[4].setComponents(s, d, h, y).normalize(), r[5].setComponents(c - s, f - d, g - h, b - y).normalize();
			else if (r[4].setComponents(c - s, f - d, g - h, b - y).normalize(), t === 2e3) r[5].setComponents(c + s, f + d, g + h, b + y).normalize();
			else if (t === 2001) r[5].setComponents(s, d, h, y).normalize();
			else throw Error(`THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: ` + t);
			return this;
		}
		intersectsObject(e) {
			if (e.boundingSphere !== void 0) e.boundingSphere === null && e.computeBoundingSphere(), Vs.copy(e.boundingSphere).applyMatrix4(e.matrixWorld);
			else {
				let t = e.geometry;
				t.boundingSphere === null && t.computeBoundingSphere(), Vs.copy(t.boundingSphere).applyMatrix4(e.matrixWorld);
			}
			return this.intersectsSphere(Vs);
		}
		intersectsSprite(e) {
			Vs.center.set(0, 0, 0);
			return Vs.radius = .7071067811865476 + Hs.distanceTo(e.center), Vs.applyMatrix4(e.matrixWorld), this.intersectsSphere(Vs);
		}
		intersectsSphere(e) {
			let t = this.planes, n = e.center, r = -e.radius;
			for (let e = 0; e < 6; e++) if (t[e].distanceToPoint(n) < r) return !1;
			return !0;
		}
		intersectsBox(e) {
			let t = this.planes;
			for (let n = 0; n < 6; n++) {
				let r = t[n];
				if (Us.x = r.normal.x > 0 ? e.max.x : e.min.x, Us.y = r.normal.y > 0 ? e.max.y : e.min.y, Us.z = r.normal.z > 0 ? e.max.z : e.min.z, r.distanceToPoint(Us) < 0) return !1;
			}
			return !0;
		}
		containsPoint(e) {
			let t = this.planes;
			for (let n = 0; n < 6; n++) if (t[n].distanceToPoint(e) < 0) return !1;
			return !0;
		}
		clone() {
			return new this.constructor().copy(this);
		}
	};
	var Gs = new V$5();
	var Ks = class Ks {
		constructor() {
			this.coordinateSystem = ur, this._frustums = [], this._count = 0;
		}
		setFromArrayCamera(e) {
			let t = e.cameras, n = this._frustums;
			for (let e = 0; e < t.length; e++) {
				let r = t[e];
				Gs.multiplyMatrices(r.projectionMatrix, r.matrixWorldInverse), n[e] === void 0 && (n[e] = new Ws()), n[e].setFromProjectionMatrix(Gs, r.coordinateSystem, r.reversedDepth);
			}
			return this._count = t.length, this;
		}
		getFrustum(e) {
			return this._frustums[e];
		}
		intersectsObject(e) {
			let t = this._frustums;
			for (let n = 0; n < this._count; n++) if (t[n].intersectsObject(e)) return !0;
			return !1;
		}
		intersectsSprite(e) {
			let t = this._frustums;
			for (let n = 0; n < this._count; n++) if (t[n].intersectsSprite(e)) return !0;
			return !1;
		}
		intersectsSphere(e) {
			let t = this._frustums;
			for (let n = 0; n < this._count; n++) if (t[n].intersectsSphere(e)) return !0;
			return !1;
		}
		intersectsBox(e) {
			let t = this._frustums;
			for (let n = 0; n < this._count; n++) if (t[n].intersectsBox(e)) return !0;
			return !1;
		}
		containsPoint(e) {
			let t = this._frustums;
			for (let n = 0; n < this._count; n++) if (t[n].containsPoint(e)) return !0;
			return !1;
		}
		copy(e) {
			this.coordinateSystem = e.coordinateSystem;
			let t = this._frustums, n = e._frustums;
			for (let r = 0; r < e._count; r++) t[r] === void 0 && (t[r] = new Ws()), t[r].copy(n[r]);
			return this._count = e._count, this;
		}
		clone() {
			return new Ks().copy(this);
		}
	};
	var Xs = class {
		constructor() {
			this.index = 0, this.pool = [], this.list = [];
		}
		push(e, t, n, r) {
			let i = this.pool, a = this.list;
			this.index >= i.length && i.push({
				start: -1,
				count: -1,
				z: -1,
				index: -1
			});
			let o = i[this.index];
			a.push(o), this.index++, o.start = e, o.count = t, o.z = n, o.index = r;
		}
		reset() {
			this.list.length = 0, this.index = 0;
		}
	};
	new V$5();
	new U$3(1, 1, 1);
	new Ws();
	new Ks();
	new Ma();
	new q$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new Xs();
	new ms();
	var pc = class extends Y$3 {
		constructor(e) {
			super(), this.isLineBasicMaterial = !0, this.type = `LineBasicMaterial`, this.color = new U$3(16777215), this.map = null, this.linewidth = 1, this.linecap = `round`, this.linejoin = `round`, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.color.copy(e.color), this.map = e.map, this.linewidth = e.linewidth, this.linecap = e.linecap, this.linejoin = e.linejoin, this.fog = e.fog, this;
		}
	};
	var mc = new R$3();
	var hc = new R$3();
	var gc = new V$5();
	var _c = new Yo();
	var vc = new q$3();
	var yc = new R$3();
	var bc = new R$3();
	var xc = class extends H$4 {
		constructor(e = new J$3(), t = new pc()) {
			super(), this.isLine = !0, this.type = `Line`, this.geometry = e, this.material = t, this.morphTargetDictionary = void 0, this.morphTargetInfluences = void 0, this.updateMorphTargets();
		}
		copy(e, t) {
			return super.copy(e, t), this.morphTargetInfluences = e.morphTargetInfluences === void 0 ? void 0 : e.morphTargetInfluences.slice(), this.morphTargetDictionary = e.morphTargetDictionary === void 0 ? void 0 : Object.assign({}, e.morphTargetDictionary), this.material = Array.isArray(e.material) ? e.material.slice() : e.material, this.geometry = e.geometry, this;
		}
		computeLineDistances() {
			let e = this.geometry;
			if (e.index === null) {
				let t = e.attributes.position, n = [0];
				for (let e = 1, r = t.count; e < r; e++) mc.fromBufferAttribute(t, e - 1), hc.fromBufferAttribute(t, e), n[e] = n[e - 1], n[e] += mc.distanceTo(hc);
				e.setAttribute(`lineDistance`, new K$2(n, 1));
			} else N$2(`Line.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.`);
			return this;
		}
		intersectsFrustum(e) {
			return e.intersectsObject(this);
		}
		raycast(e, t) {
			let n = this.geometry, r = this.matrixWorld, i = e.params.Line.threshold, a = n.drawRange;
			if (n.boundingSphere === null && n.computeBoundingSphere(), vc.copy(n.boundingSphere), vc.applyMatrix4(r), vc.radius += i, e.ray.intersectsSphere(vc) === !1) return;
			gc.copy(r).invert(), _c.copy(e.ray).applyMatrix4(gc);
			let o = i / r.getMaxScaleOnAxis(), s = o * o, c = this.isLineSegments ? 2 : 1, l = n.index, u = n.attributes.position;
			if (l !== null) {
				let n = Math.max(0, a.start), r = Math.min(l.count, a.start + a.count);
				for (let i = n, a = r - 1; i < a; i += c) {
					let n = l.getX(i), r = l.getX(i + 1), a = Sc(this, e, _c, s, n, r, i);
					a && t.push(a);
				}
				if (this.isLineLoop) {
					let i = l.getX(r - 1), a = l.getX(n), o = Sc(this, e, _c, s, i, a, r - 1);
					o && t.push(o);
				}
			} else {
				let n = Math.max(0, a.start), r = Math.min(u.count, a.start + a.count);
				for (let i = n, a = r - 1; i < a; i += c) {
					let n = Sc(this, e, _c, s, i, i + 1, i);
					n && t.push(n);
				}
				if (this.isLineLoop) {
					let i = Sc(this, e, _c, s, r - 1, n, r - 1);
					i && t.push(i);
				}
			}
		}
		updateMorphTargets() {
			let e = this.geometry.morphAttributes, t = Object.keys(e);
			if (t.length > 0) {
				let n = e[t[0]];
				if (n !== void 0) {
					this.morphTargetInfluences = [], this.morphTargetDictionary = {};
					for (let e = 0, t = n.length; e < t; e++) {
						let t = n[e].name || String(e);
						this.morphTargetInfluences.push(0), this.morphTargetDictionary[t] = e;
					}
				}
			}
		}
	};
	function Sc(e, t, n, r, i, a, o) {
		let s = e.geometry.attributes.position;
		if (mc.fromBufferAttribute(s, i), hc.fromBufferAttribute(s, a), n.distanceSqToSegment(mc, hc, yc, bc) > r) return;
		yc.applyMatrix4(e.matrixWorld);
		let c = t.ray.origin.distanceTo(yc);
		if (!(c < t.near || c > t.far)) return {
			distance: c,
			point: bc.clone().applyMatrix4(e.matrixWorld),
			index: o,
			face: null,
			faceIndex: null,
			barycoord: null,
			object: e
		};
	}
	var Cc = new R$3();
	var wc = new R$3();
	var Tc = class extends xc {
		constructor(e, t) {
			super(e, t), this.isLineSegments = !0, this.type = `LineSegments`;
		}
		computeLineDistances() {
			let e = this.geometry;
			if (e.index === null) {
				let t = e.attributes.position, n = [];
				for (let e = 0, r = t.count; e < r; e += 2) Cc.fromBufferAttribute(t, e), wc.fromBufferAttribute(t, e + 1), n[e] = e === 0 ? 0 : n[e - 1], n[e + 1] = n[e] + Cc.distanceTo(wc);
				e.setAttribute(`lineDistance`, new K$2(n, 1));
			} else N$2(`LineSegments.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.`);
			return this;
		}
	};
	var Dc = class extends Y$3 {
		constructor(e) {
			super(), this.isPointsMaterial = !0, this.type = `PointsMaterial`, this.color = new U$3(16777215), this.map = null, this.alphaMap = null, this.size = 1, this.sizeAttenuation = !0, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.color.copy(e.color), this.map = e.map, this.alphaMap = e.alphaMap, this.size = e.size, this.sizeAttenuation = e.sizeAttenuation, this.fog = e.fog, this;
		}
	};
	var Oc = new V$5();
	var kc = new Yo();
	var Ac = new q$3();
	var jc = new R$3();
	var Mc = class extends H$4 {
		constructor(e = new J$3(), t = new Dc()) {
			super(), this.isPoints = !0, this.type = `Points`, this.geometry = e, this.material = t, this.morphTargetDictionary = void 0, this.morphTargetInfluences = void 0, this.updateMorphTargets();
		}
		copy(e, t) {
			return super.copy(e, t), this.morphTargetInfluences = e.morphTargetInfluences === void 0 ? void 0 : e.morphTargetInfluences.slice(), this.morphTargetDictionary = e.morphTargetDictionary === void 0 ? void 0 : Object.assign({}, e.morphTargetDictionary), this.material = Array.isArray(e.material) ? e.material.slice() : e.material, this.geometry = e.geometry, this;
		}
		intersectsFrustum(e) {
			return e.intersectsObject(this);
		}
		raycast(e, t) {
			let n = this.geometry, r = this.matrixWorld, i = e.params.Points.threshold, a = n.drawRange;
			if (n.boundingSphere === null && n.computeBoundingSphere(), Ac.copy(n.boundingSphere), Ac.applyMatrix4(r), Ac.radius += i, e.ray.intersectsSphere(Ac) === !1) return;
			Oc.copy(r).invert(), kc.copy(e.ray).applyMatrix4(Oc);
			let o = i / r.getMaxScaleOnAxis(), s = o * o, c = n.index, l = n.attributes.position;
			if (c !== null) {
				let n = Math.max(0, a.start), i = Math.min(c.count, a.start + a.count);
				for (let a = n, o = i; a < o; a++) {
					let n = c.getX(a);
					jc.fromBufferAttribute(l, n), Nc(jc, n, s, r, e, t, this);
				}
			} else {
				let n = Math.max(0, a.start), i = Math.min(l.count, a.start + a.count);
				for (let a = n, o = i; a < o; a++) jc.fromBufferAttribute(l, a), Nc(jc, a, s, r, e, t, this);
			}
		}
		updateMorphTargets() {
			let e = this.geometry.morphAttributes, t = Object.keys(e);
			if (t.length > 0) {
				let n = e[t[0]];
				if (n !== void 0) {
					this.morphTargetInfluences = [], this.morphTargetDictionary = {};
					for (let e = 0, t = n.length; e < t; e++) {
						let t = n[e].name || String(e);
						this.morphTargetInfluences.push(0), this.morphTargetDictionary[t] = e;
					}
				}
			}
		}
	};
	function Nc(e, t, n, r, i, a, o) {
		let s = kc.distanceSqToPoint(e);
		if (s < n) {
			let n = new R$3();
			kc.closestPointToPoint(e, n), n.applyMatrix4(r);
			let c = i.ray.origin.distanceTo(n);
			if (c < i.near || c > i.far) return;
			a.push({
				distance: c,
				distanceToRay: Math.sqrt(s),
				point: n,
				index: t,
				face: null,
				faceIndex: null,
				barycoord: null,
				object: o
			});
		}
	}
	var Kc = class Kc extends J$3 {
		constructor(e = 1, t = 1, n = 1, r = 1, i = 1, a = 1) {
			super(), this.type = `BoxGeometry`, this.parameters = {
				width: e,
				height: t,
				depth: n,
				widthSegments: r,
				heightSegments: i,
				depthSegments: a
			};
			let o = this;
			r = Math.floor(r), i = Math.floor(i), a = Math.floor(a);
			let s = [], c = [], l = [], u = [], d = 0, f = 0;
			p(`z`, `y`, `x`, -1, -1, n, t, e, a, i, 0), p(`z`, `y`, `x`, 1, -1, n, t, -e, a, i, 1), p(`x`, `z`, `y`, 1, 1, e, n, t, r, a, 2), p(`x`, `z`, `y`, 1, -1, e, n, -t, r, a, 3), p(`x`, `y`, `z`, 1, -1, e, t, n, r, i, 4), p(`x`, `y`, `z`, -1, -1, e, t, -n, r, i, 5), this.setIndex(s), this.setAttribute(`position`, new K$2(c, 3)), this.setAttribute(`normal`, new K$2(l, 3)), this.setAttribute(`uv`, new K$2(u, 2));
			function p(e, t, n, r, i, a, p, m, h, g, _) {
				let v = a / h, y = p / g, b = a / 2, x = p / 2, S = m / 2, C = h + 1, w = g + 1, T = 0, E = 0, D = new R$3();
				for (let a = 0; a < w; a++) {
					let o = a * y - x;
					for (let s = 0; s < C; s++) D[e] = (s * v - b) * r, D[t] = o * i, D[n] = S, c.push(D.x, D.y, D.z), D[e] = 0, D[t] = 0, D[n] = m > 0 ? 1 : -1, l.push(D.x, D.y, D.z), u.push(s / h), u.push(1 - a / g), T += 1;
				}
				for (let e = 0; e < g; e++) for (let t = 0; t < h; t++) {
					let n = d + t + C * e, r = d + t + C * (e + 1), i = d + (t + 1) + C * (e + 1), a = d + (t + 1) + C * e;
					s.push(n, r, a), s.push(r, i, a), E += 6;
				}
				o.addGroup(f, E, _), f += E, d += T;
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Kc(e.width, e.height, e.depth, e.widthSegments, e.heightSegments, e.depthSegments);
		}
	};
	var qc = class qc extends J$3 {
		constructor(e = 1, t = 1, n = 4, r = 8, i = 1) {
			super(), this.type = `CapsuleGeometry`, this.parameters = {
				radius: e,
				height: t,
				capSegments: n,
				radialSegments: r,
				heightSegments: i
			}, t = Math.max(0, t), n = Math.max(1, Math.floor(n)), r = Math.max(3, Math.floor(r)), i = Math.max(1, Math.floor(i));
			let a = [], o = [], s = [], c = [], l = t / 2, u = Math.PI / 2 * e, d = t, f = 2 * u + d, p = n * 2 + i, m = r + 1, h = new R$3(), g = new R$3();
			for (let _ = 0; _ <= p; _++) {
				let v = 0, y = 0, b = 0, x = 0;
				if (_ <= n) {
					let t = _ / n, r = t * Math.PI / 2;
					y = -l - e * Math.cos(r), b = e * Math.sin(r), x = -e * Math.cos(r), v = t * u;
				} else if (_ <= n + i) {
					let r = (_ - n) / i;
					y = -l + r * t, b = e, x = 0, v = u + r * d;
				} else {
					let t = (_ - n - i) / n, r = t * Math.PI / 2;
					y = l + e * Math.sin(r), b = e * Math.cos(r), x = e * Math.sin(r), v = u + d + t * u;
				}
				let S = Math.max(0, Math.min(1, v / f)), C = 0;
				_ === 0 ? C = -.5 / r : _ === p && (C = .5 / r);
				for (let e = 0; e <= r; e++) {
					let t = e / r, n = t * Math.PI * 2, i = Math.sin(n), a = Math.cos(n);
					g.x = -b * a, g.y = y, g.z = b * i, o.push(g.x, g.y, g.z), h.set(-b * a, x, b * i), h.normalize(), s.push(h.x, h.y, h.z), c.push(t + C, S);
				}
				if (_ > 0) {
					let e = (_ - 1) * m;
					for (let t = 0; t < r; t++) {
						let n = e + t, r = e + t + 1, i = _ * m + t, o = _ * m + t + 1;
						a.push(n, r, i), a.push(r, o, i);
					}
				}
			}
			this.setIndex(a), this.setAttribute(`position`, new K$2(o, 3)), this.setAttribute(`normal`, new K$2(s, 3)), this.setAttribute(`uv`, new K$2(c, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new qc(e.radius, e.height, e.capSegments, e.radialSegments, e.heightSegments);
		}
	};
	var Jc = class Jc extends J$3 {
		constructor(e = 1, t = 32, n = 0, r = Math.PI * 2) {
			super(), this.type = `CircleGeometry`, this.parameters = {
				radius: e,
				segments: t,
				thetaStart: n,
				thetaLength: r
			}, t = Math.max(3, t);
			let i = [], a = [], o = [], s = [], c = new R$3(), l = new L$2();
			a.push(0, 0, 0), o.push(0, 0, 1), s.push(.5, .5);
			for (let i = 0, u = 3; i <= t; i++, u += 3) {
				let d = n + i / t * r;
				c.x = e * Math.cos(d), c.y = e * Math.sin(d), a.push(c.x, c.y, c.z), o.push(0, 0, 1), l.x = (a[u] / e + 1) / 2, l.y = (a[u + 1] / e + 1) / 2, s.push(l.x, l.y);
			}
			for (let e = 1; e <= t; e++) i.push(e, e + 1, 0);
			this.setIndex(i), this.setAttribute(`position`, new K$2(a, 3)), this.setAttribute(`normal`, new K$2(o, 3)), this.setAttribute(`uv`, new K$2(s, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Jc(e.radius, e.segments, e.thetaStart, e.thetaLength);
		}
	};
	var Yc = class Yc extends J$3 {
		constructor(e = 1, t = 1, n = 1, r = 32, i = 1, a = !1, o = 0, s = Math.PI * 2) {
			super(), this.type = `CylinderGeometry`, this.parameters = {
				radiusTop: e,
				radiusBottom: t,
				height: n,
				radialSegments: r,
				heightSegments: i,
				openEnded: a,
				thetaStart: o,
				thetaLength: s
			};
			let c = this;
			r = Math.floor(r), i = Math.floor(i);
			let l = [], u = [], d = [], f = [], p = 0, m = [], h = n / 2, g = 0;
			_(), a === !1 && (e > 0 && v(!0), t > 0 && v(!1)), this.setIndex(l), this.setAttribute(`position`, new K$2(u, 3)), this.setAttribute(`normal`, new K$2(d, 3)), this.setAttribute(`uv`, new K$2(f, 2));
			function _() {
				let a = new R$3(), _ = new R$3(), v = 0, y = (t - e) / n;
				for (let c = 0; c <= i; c++) {
					let l = [], g = c / i, v = g * (t - e) + e;
					for (let e = 0; e <= r; e++) {
						let t = e / r, i = t * s + o, c = Math.sin(i), m = Math.cos(i);
						_.x = v * c, _.y = -g * n + h, _.z = v * m, u.push(_.x, _.y, _.z), a.set(c, y, m).normalize(), d.push(a.x, a.y, a.z), f.push(t, 1 - g), l.push(p++);
					}
					m.push(l);
				}
				for (let n = 0; n < r; n++) for (let r = 0; r < i; r++) {
					let a = m[r][n], o = m[r + 1][n], s = m[r + 1][n + 1], c = m[r][n + 1];
					(e > 0 || r !== 0) && (l.push(a, o, c), v += 3), (t > 0 || r !== i - 1) && (l.push(o, s, c), v += 3);
				}
				c.addGroup(g, v, 0), g += v;
			}
			function v(n) {
				let i = p, a = new L$2(), m = new R$3(), _ = 0, v = n === !0 ? e : t, y = n === !0 ? 1 : -1;
				for (let e = 1; e <= r; e++) u.push(0, h * y, 0), d.push(0, y, 0), f.push(.5, .5), p++;
				let b = p;
				for (let e = 0; e <= r; e++) {
					let t = e / r * s + o, n = Math.cos(t), i = Math.sin(t);
					m.x = v * i, m.y = h * y, m.z = v * n, u.push(m.x, m.y, m.z), d.push(0, y, 0), a.x = n * .5 + .5, a.y = i * .5 * y + .5, f.push(a.x, a.y), p++;
				}
				for (let e = 0; e < r; e++) {
					let t = i + e, r = b + e;
					n === !0 ? l.push(r, r + 1, t) : l.push(r + 1, r, t), _ += 3;
				}
				c.addGroup(g, _, n === !0 ? 1 : 2), g += _;
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Yc(e.radiusTop, e.radiusBottom, e.height, e.radialSegments, e.heightSegments, e.openEnded, e.thetaStart, e.thetaLength);
		}
	};
	var Xc = class Xc extends Yc {
		constructor(e = 1, t = 1, n = 32, r = 1, i = !1, a = 0, o = Math.PI * 2) {
			super(0, e, t, n, r, i, a, o), this.type = `ConeGeometry`, this.parameters = {
				radius: e,
				height: t,
				radialSegments: n,
				heightSegments: r,
				openEnded: i,
				thetaStart: a,
				thetaLength: o
			};
		}
		static fromJSON(e) {
			return new Xc(e.radius, e.height, e.radialSegments, e.heightSegments, e.openEnded, e.thetaStart, e.thetaLength);
		}
	};
	var Zc = class Zc extends J$3 {
		constructor(e = [], t = [], n = 1, r = 0) {
			super(), this.type = `PolyhedronGeometry`, this.parameters = {
				vertices: e,
				indices: t,
				radius: n,
				detail: r
			};
			let i = [], a = [];
			o(r), c(n), l(), this.setAttribute(`position`, new K$2(i, 3)), this.setAttribute(`normal`, new K$2(i.slice(), 3)), this.setAttribute(`uv`, new K$2(a, 2)), r === 0 ? this.computeVertexNormals() : this.normalizeNormals();
			function o(e) {
				let n = new R$3(), r = new R$3(), i = new R$3();
				for (let a = 0; a < t.length; a += 3) f(t[a + 0], n), f(t[a + 1], r), f(t[a + 2], i), s(n, r, i, e);
			}
			function s(e, t, n, r) {
				let i = r + 1, a = [];
				for (let r = 0; r <= i; r++) {
					a[r] = [];
					let o = e.clone().lerp(n, r / i), s = t.clone().lerp(n, r / i), c = i - r;
					for (let e = 0; e <= c; e++) e === 0 && r === i ? a[r][e] = o : a[r][e] = o.clone().lerp(s, e / c);
				}
				for (let e = 0; e < i; e++) for (let t = 0; t < 2 * (i - e) - 1; t++) {
					let n = Math.floor(t / 2);
					t % 2 == 0 ? (d(a[e][n + 1]), d(a[e + 1][n]), d(a[e][n])) : (d(a[e][n + 1]), d(a[e + 1][n + 1]), d(a[e + 1][n]));
				}
			}
			function c(e) {
				let t = new R$3();
				for (let n = 0; n < i.length; n += 3) t.x = i[n + 0], t.y = i[n + 1], t.z = i[n + 2], t.normalize().multiplyScalar(e), i[n + 0] = t.x, i[n + 1] = t.y, i[n + 2] = t.z;
			}
			function l() {
				let e = new R$3();
				for (let t = 0; t < i.length; t += 3) {
					e.x = i[t + 0], e.y = i[t + 1], e.z = i[t + 2];
					let n = h(e) / 2 / Math.PI + .5, r = g(e) / Math.PI + .5;
					a.push(n, 1 - r);
				}
				p(), u();
			}
			function u() {
				for (let e = 0; e < a.length; e += 6) {
					let t = a[e + 0], n = a[e + 2], r = a[e + 4];
					Math.max(t, n, r) > .9 && Math.min(t, n, r) < .1 && (t < .2 && (a[e + 0] += 1), n < .2 && (a[e + 2] += 1), r < .2 && (a[e + 4] += 1));
				}
			}
			function d(e) {
				i.push(e.x, e.y, e.z);
			}
			function f(t, n) {
				let r = t * 3;
				n.x = e[r + 0], n.y = e[r + 1], n.z = e[r + 2];
			}
			function p() {
				let e = new R$3(), t = new R$3(), n = new R$3(), r = new R$3(), o = new L$2(), s = new L$2(), c = new L$2();
				for (let l = 0, u = 0; l < i.length; l += 9, u += 6) {
					e.set(i[l + 0], i[l + 1], i[l + 2]), t.set(i[l + 3], i[l + 4], i[l + 5]), n.set(i[l + 6], i[l + 7], i[l + 8]), o.set(a[u + 0], a[u + 1]), s.set(a[u + 2], a[u + 3]), c.set(a[u + 4], a[u + 5]), r.copy(e).add(t).add(n).divideScalar(3);
					let d = h(r);
					m(o, u + 0, e, d), m(s, u + 2, t, d), m(c, u + 4, n, d);
				}
			}
			function m(e, t, n, r) {
				r < 0 && e.x === 1 && (a[t] = e.x - 1), n.x === 0 && n.z === 0 && (a[t] = r / 2 / Math.PI + .5);
			}
			function h(e) {
				return Math.atan2(e.z, -e.x);
			}
			function g(e) {
				return Math.atan2(-e.y, Math.sqrt(e.x * e.x + e.z * e.z));
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Zc(e.vertices, e.indices, e.radius, e.detail);
		}
	};
	var Qc = class Qc extends Zc {
		constructor(e = 1, t = 0) {
			let n = (1 + Math.sqrt(5)) / 2, r = 1 / n, i = [
				-1,
				-1,
				-1,
				-1,
				-1,
				1,
				-1,
				1,
				-1,
				-1,
				1,
				1,
				1,
				-1,
				-1,
				1,
				-1,
				1,
				1,
				1,
				-1,
				1,
				1,
				1,
				0,
				-r,
				-n,
				0,
				-r,
				n,
				0,
				r,
				-n,
				0,
				r,
				n,
				-r,
				-n,
				0,
				-r,
				n,
				0,
				r,
				-n,
				0,
				r,
				n,
				0,
				-n,
				0,
				-r,
				n,
				0,
				-r,
				-n,
				0,
				r,
				n,
				0,
				r
			];
			super(i, [
				3,
				11,
				7,
				3,
				7,
				15,
				3,
				15,
				13,
				7,
				19,
				17,
				7,
				17,
				6,
				7,
				6,
				15,
				17,
				4,
				8,
				17,
				8,
				10,
				17,
				10,
				6,
				8,
				0,
				16,
				8,
				16,
				2,
				8,
				2,
				10,
				0,
				12,
				1,
				0,
				1,
				18,
				0,
				18,
				16,
				6,
				10,
				2,
				6,
				2,
				13,
				6,
				13,
				15,
				2,
				16,
				18,
				2,
				18,
				3,
				2,
				3,
				13,
				18,
				1,
				9,
				18,
				9,
				11,
				18,
				11,
				3,
				4,
				14,
				12,
				4,
				12,
				0,
				4,
				0,
				8,
				11,
				9,
				5,
				11,
				5,
				19,
				11,
				19,
				7,
				19,
				5,
				14,
				19,
				14,
				4,
				19,
				4,
				17,
				1,
				12,
				14,
				1,
				14,
				5,
				1,
				5,
				9
			], e, t), this.type = `DodecahedronGeometry`, this.parameters = {
				radius: e,
				detail: t
			};
		}
		static fromJSON(e) {
			return new Qc(e.radius, e.detail);
		}
	};
	var $c = new R$3();
	var el = new R$3();
	var tl = new R$3();
	var nl = new ja();
	var rl = class extends J$3 {
		constructor(e = null, t = 1) {
			if (super(), this.type = `EdgesGeometry`, this.parameters = {
				geometry: e,
				thresholdAngle: t
			}, e !== null) {
				let n = 1e4, r = Math.cos(Lr * t), i = e.getIndex(), a = e.getAttribute(`position`), o = i ? i.count : a.count, s = [
					0,
					0,
					0
				], c = [
					`a`,
					`b`,
					`c`
				], l = [
					,
					,
					,
				], u = /* @__PURE__ */ new Map(), d = [];
				for (let e = 0; e < o; e += 3) {
					i ? (s[0] = i.getX(e), s[1] = i.getX(e + 1), s[2] = i.getX(e + 2)) : (s[0] = e, s[1] = e + 1, s[2] = e + 2);
					let { a: t, b: o, c: f } = nl;
					if (t.fromBufferAttribute(a, s[0]), o.fromBufferAttribute(a, s[1]), f.fromBufferAttribute(a, s[2]), nl.getNormal(tl), l[0] = `${Math.round(t.x * n)},${Math.round(t.y * n)},${Math.round(t.z * n)}`, l[1] = `${Math.round(o.x * n)},${Math.round(o.y * n)},${Math.round(o.z * n)}`, l[2] = `${Math.round(f.x * n)},${Math.round(f.y * n)},${Math.round(f.z * n)}`, l[0] !== l[1] && l[1] !== l[2] && l[2] !== l[0]) for (let e = 0; e < 3; e++) {
						let t = (e + 1) % 3, n = l[e], i = l[t], a = nl[c[e]], o = nl[c[t]], f = `${n}_${i}`, p = `${i}_${n}`, m = u.get(p);
						m ? (tl.dot(m.normal) <= r && (d.push(a.x, a.y, a.z), d.push(o.x, o.y, o.z)), u.set(p, null)) : u.has(f) || u.set(f, {
							index0: s[e],
							index1: s[t],
							normal: tl.clone()
						});
					}
				}
				for (let e of u.values()) if (e) {
					let { index0: t, index1: n } = e;
					$c.fromBufferAttribute(a, t), el.fromBufferAttribute(a, n), d.push($c.x, $c.y, $c.z), d.push(el.x, el.y, el.z);
				}
				this.setAttribute(`position`, new K$2(d, 3));
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
	};
	var il = class {
		constructor() {
			this.type = `Curve`, this.arcLengthDivisions = 200, this.needsUpdate = !1, this.cacheArcLengths = null;
		}
		getPoint() {
			N$2(`Curve: .getPoint() not implemented.`);
		}
		getPointAt(e, t) {
			let n = this.getUtoTmapping(e);
			return this.getPoint(n, t);
		}
		getPoints(e = 5) {
			let t = [];
			for (let n = 0; n <= e; n++) t.push(this.getPoint(n / e));
			return t;
		}
		getSpacedPoints(e = 5) {
			let t = [];
			for (let n = 0; n <= e; n++) t.push(this.getPointAt(n / e));
			return t;
		}
		getLength() {
			let e = this.getLengths();
			return e[e.length - 1];
		}
		getLengths(e = this.arcLengthDivisions) {
			if (this.cacheArcLengths && this.cacheArcLengths.length === e + 1 && !this.needsUpdate) return this.cacheArcLengths;
			this.needsUpdate = !1;
			let t = [], n, r = this.getPoint(0), i = 0;
			t.push(0);
			for (let a = 1; a <= e; a++) n = this.getPoint(a / e), i += n.distanceTo(r), t.push(i), r = n;
			return this.cacheArcLengths = t, t;
		}
		updateArcLengths() {
			this.needsUpdate = !0, this.getLengths();
		}
		getUtoTmapping(e, t = null) {
			let n = this.getLengths(), r = 0, i = n.length, a;
			a = t || e * n[i - 1];
			let o = 0, s = i - 1, c;
			for (; o <= s;) if (r = Math.floor(o + (s - o) / 2), c = n[r] - a, c < 0) o = r + 1;
			else if (c > 0) s = r - 1;
			else {
				s = r;
				break;
			}
			if (r = s, n[r] === a) return r / (i - 1);
			let l = n[r], u = n[r + 1] - l, d = (a - l) / u;
			return (r + d) / (i - 1);
		}
		getTangent(e, t) {
			let n = 1e-4, r = e - n, i = e + n;
			r < 0 && (r = 0), i > 1 && (i = 1);
			let a = this.getPoint(r), o = this.getPoint(i), s = t || (a.isVector2 ? new L$2() : new R$3());
			return s.copy(o).sub(a).normalize(), s;
		}
		getTangentAt(e, t) {
			let n = this.getUtoTmapping(e);
			return this.getTangent(n, t);
		}
		computeFrenetFrames(e, t = !1) {
			let n = new R$3(), r = [], i = [], a = [], o = new R$3(), s = new V$5();
			for (let t = 0; t <= e; t++) {
				let n = t / e;
				r[t] = this.getTangentAt(n, new R$3());
			}
			i[0] = new R$3(), a[0] = new R$3();
			let c = Number.MAX_VALUE, l = Math.abs(r[0].x), u = Math.abs(r[0].y), d = Math.abs(r[0].z);
			l <= c && (c = l, n.set(1, 0, 0)), u <= c && (c = u, n.set(0, 1, 0)), d <= c && n.set(0, 0, 1), o.crossVectors(r[0], n).normalize(), i[0].crossVectors(r[0], o), a[0].crossVectors(r[0], i[0]);
			for (let t = 1; t <= e; t++) {
				if (i[t] = i[t - 1].clone(), a[t] = a[t - 1].clone(), o.crossVectors(r[t - 1], r[t]), o.length() > 2 ** -52) {
					o.normalize();
					let e = Math.acos(I$2(r[t - 1].dot(r[t]), -1, 1));
					i[t].applyMatrix4(s.makeRotationAxis(o, e));
				}
				a[t].crossVectors(r[t], i[t]);
			}
			if (t === !0) {
				let t = Math.acos(I$2(i[0].dot(i[e]), -1, 1));
				t /= e, r[0].dot(o.crossVectors(i[0], i[e])) > 0 && (t = -t);
				for (let n = 1; n <= e; n++) i[n].applyMatrix4(s.makeRotationAxis(r[n], t * n)), a[n].crossVectors(r[n], i[n]);
			}
			return {
				tangents: r,
				normals: i,
				binormals: a
			};
		}
		clone() {
			return new this.constructor().copy(this);
		}
		copy(e) {
			return this.arcLengthDivisions = e.arcLengthDivisions, this.cacheArcLengths = null, this;
		}
		toJSON() {
			let e = { metadata: {
				version: 4.7,
				type: `Curve`,
				generator: `Curve.toJSON`
			} };
			return e.arcLengthDivisions = this.arcLengthDivisions, e.type = this.type, e;
		}
		fromJSON(e) {
			return this.arcLengthDivisions = e.arcLengthDivisions, this.cacheArcLengths = null, this;
		}
	};
	var al = class extends il {
		constructor(e = 0, t = 0, n = 1, r = 1, i = 0, a = Math.PI * 2, o = !1, s = 0) {
			super(), this.isEllipseCurve = !0, this.type = `EllipseCurve`, this.aX = e, this.aY = t, this.xRadius = n, this.yRadius = r, this.aStartAngle = i, this.aEndAngle = a, this.aClockwise = o, this.aRotation = s;
		}
		getPoint(e, t = new L$2()) {
			let n = t, r = Math.PI * 2, i = this.aEndAngle - this.aStartAngle, a = Math.abs(i) < 2 ** -52;
			for (; i < 0;) i += r;
			for (; i > r;) i -= r;
			i < 2 ** -52 && (i = a ? 0 : r), this.aClockwise === !0 && !a && (i === r ? i = -r : i -= r);
			let o = this.aStartAngle + e * i, s = this.aX + this.xRadius * Math.cos(o), c = this.aY + this.yRadius * Math.sin(o);
			if (this.aRotation !== 0) {
				let e = Math.cos(this.aRotation), t = Math.sin(this.aRotation), n = s - this.aX, r = c - this.aY;
				s = n * e - r * t + this.aX, c = n * t + r * e + this.aY;
			}
			return n.set(s, c);
		}
		copy(e) {
			return super.copy(e), this.aX = e.aX, this.aY = e.aY, this.xRadius = e.xRadius, this.yRadius = e.yRadius, this.aStartAngle = e.aStartAngle, this.aEndAngle = e.aEndAngle, this.aClockwise = e.aClockwise, this.aRotation = e.aRotation, this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.aX = this.aX, e.aY = this.aY, e.xRadius = this.xRadius, e.yRadius = this.yRadius, e.aStartAngle = this.aStartAngle, e.aEndAngle = this.aEndAngle, e.aClockwise = this.aClockwise, e.aRotation = this.aRotation, e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.aX = e.aX, this.aY = e.aY, this.xRadius = e.xRadius, this.yRadius = e.yRadius, this.aStartAngle = e.aStartAngle, this.aEndAngle = e.aEndAngle, this.aClockwise = e.aClockwise, this.aRotation = e.aRotation, this;
		}
	};
	var ol = class extends al {
		constructor(e, t, n, r, i, a) {
			super(e, t, n, n, r, i, a), this.isArcCurve = !0, this.type = `ArcCurve`;
		}
	};
	function sl() {
		let e = 0, t = 0, n = 0, r = 0;
		function i(i, a, o, s) {
			e = i, t = o, n = -3 * i + 3 * a - 2 * o - s, r = 2 * i - 2 * a + o + s;
		}
		return {
			initCatmullRom: function(e, t, n, r, a) {
				i(t, n, a * (n - e), a * (r - t));
			},
			initNonuniformCatmullRom: function(e, t, n, r, a, o, s) {
				let c = (t - e) / a - (n - e) / (a + o) + (n - t) / o, l = (n - t) / o - (r - t) / (o + s) + (r - n) / s;
				c *= o, l *= o, i(t, n, c, l);
			},
			calc: function(i) {
				let a = i * i, o = a * i;
				return e + t * i + n * a + r * o;
			}
		};
	}
	var cl = new R$3();
	var ll = new R$3();
	var ul = new sl();
	var dl = new sl();
	var fl = new sl();
	var pl = class extends il {
		constructor(e = [], t = !1, n = `centripetal`, r = .5) {
			super(), this.isCatmullRomCurve3 = !0, this.type = `CatmullRomCurve3`, this.points = e, this.closed = t, this.curveType = n, this.tension = r;
		}
		getPoint(e, t = new R$3()) {
			let n = t, r = this.points, i = r.length, a = (i - +!this.closed) * e, o = Math.floor(a), s = a - o;
			this.closed ? o += o > 0 ? 0 : (Math.floor(Math.abs(o) / i) + 1) * i : s === 0 && o === i - 1 && (o = i - 2, s = 1);
			let c, l;
			this.closed || o > 0 ? c = r[(o - 1) % i] : (ll.subVectors(r[0], r[1]).add(r[0]), c = ll);
			let u = r[o % i], d = r[(o + 1) % i];
			if (this.closed || o + 2 < i ? l = r[(o + 2) % i] : (cl.subVectors(r[i - 1], r[i - 2]).add(r[i - 1]), l = cl), this.curveType === `centripetal` || this.curveType === `chordal`) {
				let e = this.curveType === `chordal` ? .5 : .25, t = c.distanceToSquared(u) ** +e, n = u.distanceToSquared(d) ** +e, r = d.distanceToSquared(l) ** +e;
				n < 1e-4 && (n = 1), t < 1e-4 && (t = n), r < 1e-4 && (r = n), ul.initNonuniformCatmullRom(c.x, u.x, d.x, l.x, t, n, r), dl.initNonuniformCatmullRom(c.y, u.y, d.y, l.y, t, n, r), fl.initNonuniformCatmullRom(c.z, u.z, d.z, l.z, t, n, r);
			} else this.curveType === `catmullrom` && (ul.initCatmullRom(c.x, u.x, d.x, l.x, this.tension), dl.initCatmullRom(c.y, u.y, d.y, l.y, this.tension), fl.initCatmullRom(c.z, u.z, d.z, l.z, this.tension));
			return n.set(ul.calc(s), dl.calc(s), fl.calc(s)), n;
		}
		copy(e) {
			super.copy(e), this.points = [];
			for (let t = 0, n = e.points.length; t < n; t++) {
				let n = e.points[t];
				this.points.push(n.clone());
			}
			return this.closed = e.closed, this.curveType = e.curveType, this.tension = e.tension, this;
		}
		toJSON() {
			let e = super.toJSON();
			e.points = [];
			for (let t = 0, n = this.points.length; t < n; t++) {
				let n = this.points[t];
				e.points.push(n.toArray());
			}
			return e.closed = this.closed, e.curveType = this.curveType, e.tension = this.tension, e;
		}
		fromJSON(e) {
			super.fromJSON(e), this.points = [];
			for (let t = 0, n = e.points.length; t < n; t++) {
				let n = e.points[t];
				this.points.push(new R$3().fromArray(n));
			}
			return this.closed = e.closed, this.curveType = e.curveType, this.tension = e.tension, this;
		}
	};
	function ml(e, t, n, r, i) {
		let a = (r - t) * .5, o = (i - n) * .5, s = e * e, c = e * s;
		return (2 * n - 2 * r + a + o) * c + (-3 * n + 3 * r - 2 * a - o) * s + a * e + n;
	}
	function hl(e, t) {
		let n = 1 - e;
		return n * n * t;
	}
	function gl(e, t) {
		return 2 * (1 - e) * e * t;
	}
	function _l(e, t) {
		return e * e * t;
	}
	function vl(e, t, n, r) {
		return hl(e, t) + gl(e, n) + _l(e, r);
	}
	function yl(e, t) {
		let n = 1 - e;
		return n * n * n * t;
	}
	function bl(e, t) {
		let n = 1 - e;
		return 3 * n * n * e * t;
	}
	function xl(e, t) {
		return 3 * (1 - e) * e * e * t;
	}
	function Sl(e, t) {
		return e * e * e * t;
	}
	function Cl(e, t, n, r, i) {
		return yl(e, t) + bl(e, n) + xl(e, r) + Sl(e, i);
	}
	var wl = class extends il {
		constructor(e = new L$2(), t = new L$2(), n = new L$2(), r = new L$2()) {
			super(), this.isCubicBezierCurve = !0, this.type = `CubicBezierCurve`, this.v0 = e, this.v1 = t, this.v2 = n, this.v3 = r;
		}
		getPoint(e, t = new L$2()) {
			let n = t, r = this.v0, i = this.v1, a = this.v2, o = this.v3;
			return n.set(Cl(e, r.x, i.x, a.x, o.x), Cl(e, r.y, i.y, a.y, o.y)), n;
		}
		copy(e) {
			return super.copy(e), this.v0.copy(e.v0), this.v1.copy(e.v1), this.v2.copy(e.v2), this.v3.copy(e.v3), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v0 = this.v0.toArray(), e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e.v3 = this.v3.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v0.fromArray(e.v0), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this.v3.fromArray(e.v3), this;
		}
	};
	var Tl = class extends il {
		constructor(e = new R$3(), t = new R$3(), n = new R$3(), r = new R$3()) {
			super(), this.isCubicBezierCurve3 = !0, this.type = `CubicBezierCurve3`, this.v0 = e, this.v1 = t, this.v2 = n, this.v3 = r;
		}
		getPoint(e, t = new R$3()) {
			let n = t, r = this.v0, i = this.v1, a = this.v2, o = this.v3;
			return n.set(Cl(e, r.x, i.x, a.x, o.x), Cl(e, r.y, i.y, a.y, o.y), Cl(e, r.z, i.z, a.z, o.z)), n;
		}
		copy(e) {
			return super.copy(e), this.v0.copy(e.v0), this.v1.copy(e.v1), this.v2.copy(e.v2), this.v3.copy(e.v3), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v0 = this.v0.toArray(), e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e.v3 = this.v3.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v0.fromArray(e.v0), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this.v3.fromArray(e.v3), this;
		}
	};
	var El = class extends il {
		constructor(e = new L$2(), t = new L$2()) {
			super(), this.isLineCurve = !0, this.type = `LineCurve`, this.v1 = e, this.v2 = t;
		}
		getPoint(e, t = new L$2()) {
			let n = t;
			return e === 1 ? n.copy(this.v2) : (n.copy(this.v2).sub(this.v1), n.multiplyScalar(e).add(this.v1)), n;
		}
		getPointAt(e, t) {
			return this.getPoint(e, t);
		}
		getTangent(e, t = new L$2()) {
			return t.subVectors(this.v2, this.v1).normalize();
		}
		getTangentAt(e, t) {
			return this.getTangent(e, t);
		}
		copy(e) {
			return super.copy(e), this.v1.copy(e.v1), this.v2.copy(e.v2), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this;
		}
	};
	var Dl = class extends il {
		constructor(e = new R$3(), t = new R$3()) {
			super(), this.isLineCurve3 = !0, this.type = `LineCurve3`, this.v1 = e, this.v2 = t;
		}
		getPoint(e, t = new R$3()) {
			let n = t;
			return e === 1 ? n.copy(this.v2) : (n.copy(this.v2).sub(this.v1), n.multiplyScalar(e).add(this.v1)), n;
		}
		getPointAt(e, t) {
			return this.getPoint(e, t);
		}
		getTangent(e, t = new R$3()) {
			return t.subVectors(this.v2, this.v1).normalize();
		}
		getTangentAt(e, t) {
			return this.getTangent(e, t);
		}
		copy(e) {
			return super.copy(e), this.v1.copy(e.v1), this.v2.copy(e.v2), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this;
		}
	};
	var Ol = class extends il {
		constructor(e = new L$2(), t = new L$2(), n = new L$2()) {
			super(), this.isQuadraticBezierCurve = !0, this.type = `QuadraticBezierCurve`, this.v0 = e, this.v1 = t, this.v2 = n;
		}
		getPoint(e, t = new L$2()) {
			let n = t, r = this.v0, i = this.v1, a = this.v2;
			return n.set(vl(e, r.x, i.x, a.x), vl(e, r.y, i.y, a.y)), n;
		}
		copy(e) {
			return super.copy(e), this.v0.copy(e.v0), this.v1.copy(e.v1), this.v2.copy(e.v2), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v0 = this.v0.toArray(), e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v0.fromArray(e.v0), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this;
		}
	};
	var kl = class extends il {
		constructor(e = new R$3(), t = new R$3(), n = new R$3()) {
			super(), this.isQuadraticBezierCurve3 = !0, this.type = `QuadraticBezierCurve3`, this.v0 = e, this.v1 = t, this.v2 = n;
		}
		getPoint(e, t = new R$3()) {
			let n = t, r = this.v0, i = this.v1, a = this.v2;
			return n.set(vl(e, r.x, i.x, a.x), vl(e, r.y, i.y, a.y), vl(e, r.z, i.z, a.z)), n;
		}
		copy(e) {
			return super.copy(e), this.v0.copy(e.v0), this.v1.copy(e.v1), this.v2.copy(e.v2), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.v0 = this.v0.toArray(), e.v1 = this.v1.toArray(), e.v2 = this.v2.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.v0.fromArray(e.v0), this.v1.fromArray(e.v1), this.v2.fromArray(e.v2), this;
		}
	};
	var Al = class extends il {
		constructor(e = []) {
			super(), this.isSplineCurve = !0, this.type = `SplineCurve`, this.points = e;
		}
		getPoint(e, t = new L$2()) {
			let n = t, r = this.points, i = (r.length - 1) * e, a = Math.floor(i), o = i - a, s = r[a === 0 ? a : a - 1], c = r[a], l = r[a > r.length - 2 ? r.length - 1 : a + 1], u = r[a > r.length - 3 ? r.length - 1 : a + 2];
			return n.set(ml(o, s.x, c.x, l.x, u.x), ml(o, s.y, c.y, l.y, u.y)), n;
		}
		copy(e) {
			super.copy(e), this.points = [];
			for (let t = 0, n = e.points.length; t < n; t++) {
				let n = e.points[t];
				this.points.push(n.clone());
			}
			return this;
		}
		toJSON() {
			let e = super.toJSON();
			e.points = [];
			for (let t = 0, n = this.points.length; t < n; t++) {
				let n = this.points[t];
				e.points.push(n.toArray());
			}
			return e;
		}
		fromJSON(e) {
			super.fromJSON(e), this.points = [];
			for (let t = 0, n = e.points.length; t < n; t++) {
				let n = e.points[t];
				this.points.push(new L$2().fromArray(n));
			}
			return this;
		}
	};
	var jl = Object.freeze({
		__proto__: null,
		ArcCurve: ol,
		CatmullRomCurve3: pl,
		CubicBezierCurve: wl,
		CubicBezierCurve3: Tl,
		EllipseCurve: al,
		LineCurve: El,
		LineCurve3: Dl,
		QuadraticBezierCurve: Ol,
		QuadraticBezierCurve3: kl,
		SplineCurve: Al
	});
	var Ml = class extends il {
		constructor() {
			super(), this.type = `CurvePath`, this.curves = [], this.autoClose = !1, this.cacheLengths = null;
		}
		add(e) {
			this.curves.push(e);
		}
		closePath() {
			let e = this.curves[0].getPoint(0), t = this.curves[this.curves.length - 1].getPoint(1);
			if (!e.equals(t)) {
				let n = e.isVector2 === !0 ? `LineCurve` : `LineCurve3`;
				this.curves.push(new jl[n](t, e));
			}
			return this;
		}
		getPoint(e, t) {
			let n = e * this.getLength(), r = this.getCurveLengths(), i = 0;
			for (; i < r.length;) {
				if (r[i] >= n) {
					let e = r[i] - n, a = this.curves[i], o = a.getLength(), s = o === 0 ? 0 : 1 - e / o;
					return a.getPointAt(s, t);
				}
				i++;
			}
			return null;
		}
		getLength() {
			let e = this.getCurveLengths();
			return e[e.length - 1];
		}
		updateArcLengths() {
			this.needsUpdate = !0, this.cacheLengths = null, this.getCurveLengths();
		}
		getCurveLengths() {
			if (this.cacheLengths && this.cacheLengths.length === this.curves.length) return this.cacheLengths;
			let e = [], t = 0;
			for (let n = 0, r = this.curves.length; n < r; n++) t += this.curves[n].getLength(), e.push(t);
			return this.cacheLengths = e, e;
		}
		getSpacedPoints(e = 40) {
			let t = [];
			for (let n = 0; n <= e; n++) t.push(this.getPoint(n / e));
			return this.autoClose && t.push(t[0]), t;
		}
		getPoints(e = 12) {
			let t = [], n;
			for (let r = 0, i = this.curves; r < i.length; r++) {
				let a = i[r], o = a.isEllipseCurve ? e * 2 : a.isLineCurve || a.isLineCurve3 ? 1 : a.isSplineCurve ? e * a.points.length : e, s = a.getPoints(o);
				for (let e = 0; e < s.length; e++) {
					let r = s[e];
					n && n.equals(r) || (t.push(r), n = r);
				}
			}
			return this.autoClose && t.length > 1 && !t[t.length - 1].equals(t[0]) && t.push(t[0]), t;
		}
		copy(e) {
			super.copy(e), this.curves = [];
			for (let t = 0, n = e.curves.length; t < n; t++) {
				let n = e.curves[t];
				this.curves.push(n.clone());
			}
			return this.autoClose = e.autoClose, this.cacheLengths = null, this;
		}
		toJSON() {
			let e = super.toJSON();
			e.autoClose = this.autoClose, e.curves = [];
			for (let t = 0, n = this.curves.length; t < n; t++) {
				let n = this.curves[t];
				e.curves.push(n.toJSON());
			}
			return e;
		}
		fromJSON(e) {
			super.fromJSON(e), this.autoClose = e.autoClose, this.curves = [];
			for (let t = 0, n = e.curves.length; t < n; t++) {
				let n = e.curves[t];
				this.curves.push(new jl[n.type]().fromJSON(n));
			}
			return this.cacheLengths = null, this;
		}
	};
	var Nl = class extends Ml {
		constructor(e) {
			super(), this.type = `Path`, this.currentPoint = new L$2(), e && this.setFromPoints(e);
		}
		setFromPoints(e) {
			this.moveTo(e[0].x, e[0].y);
			for (let t = 1, n = e.length; t < n; t++) this.lineTo(e[t].x, e[t].y);
			return this;
		}
		moveTo(e, t) {
			return this.currentPoint.set(e, t), this;
		}
		lineTo(e, t) {
			let n = new El(this.currentPoint.clone(), new L$2(e, t));
			return this.curves.push(n), this.currentPoint.set(e, t), this;
		}
		quadraticCurveTo(e, t, n, r) {
			let i = new Ol(this.currentPoint.clone(), new L$2(e, t), new L$2(n, r));
			return this.curves.push(i), this.currentPoint.set(n, r), this;
		}
		bezierCurveTo(e, t, n, r, i, a) {
			let o = new wl(this.currentPoint.clone(), new L$2(e, t), new L$2(n, r), new L$2(i, a));
			return this.curves.push(o), this.currentPoint.set(i, a), this;
		}
		splineThru(e) {
			let n = new Al([this.currentPoint.clone()].concat(e));
			return this.curves.push(n), this.currentPoint.copy(e[e.length - 1]), this;
		}
		arc(e, t, n, r, i, a) {
			let o = this.currentPoint.x, s = this.currentPoint.y;
			return this.absarc(e + o, t + s, n, r, i, a), this;
		}
		absarc(e, t, n, r, i, a) {
			return this.absellipse(e, t, n, n, r, i, a), this;
		}
		ellipse(e, t, n, r, i, a, o, s) {
			let c = this.currentPoint.x, l = this.currentPoint.y;
			return this.absellipse(e + c, t + l, n, r, i, a, o, s), this;
		}
		absellipse(e, t, n, r, i, a, o, s) {
			let c = new al(e, t, n, r, i, a, o, s);
			if (this.curves.length > 0) {
				let e = c.getPoint(0);
				e.equals(this.currentPoint) || this.lineTo(e.x, e.y);
			}
			this.curves.push(c);
			let l = c.getPoint(1);
			return this.currentPoint.copy(l), this;
		}
		copy(e) {
			return super.copy(e), this.currentPoint.copy(e.currentPoint), this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.currentPoint = this.currentPoint.toArray(), e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.currentPoint.fromArray(e.currentPoint), this;
		}
	};
	var Pl = class extends Nl {
		constructor(e) {
			super(e), this.uuid = zr(), this.type = `Shape`, this.holes = [];
		}
		getPointsHoles(e) {
			let t = [];
			for (let n = 0, r = this.holes.length; n < r; n++) t[n] = this.holes[n].getPoints(e);
			return t;
		}
		extractPoints(e) {
			return {
				shape: this.getPoints(e),
				holes: this.getPointsHoles(e)
			};
		}
		copy(e) {
			super.copy(e), this.holes = [];
			for (let t = 0, n = e.holes.length; t < n; t++) {
				let n = e.holes[t];
				this.holes.push(n.clone());
			}
			return this;
		}
		toJSON() {
			let e = super.toJSON();
			e.uuid = this.uuid, e.holes = [];
			for (let t = 0, n = this.holes.length; t < n; t++) {
				let n = this.holes[t];
				e.holes.push(n.toJSON());
			}
			return e;
		}
		fromJSON(e) {
			super.fromJSON(e), this.uuid = e.uuid, this.holes = [];
			for (let t = 0, n = e.holes.length; t < n; t++) {
				let n = e.holes[t];
				this.holes.push(new Nl().fromJSON(n));
			}
			return this;
		}
	};
	function Fl(e, t, n = 2) {
		let r = t && t.length, i = r ? t[0] * n : e.length, a = Il(e, 0, i, n, !0), o = [];
		if (!a || a.next === a.prev) return o;
		let s, c, l;
		if (r && (a = Ul(e, t, a, n)), e.length > 80 * n) {
			s = e[0], c = e[1];
			let t = s, r = c;
			for (let a = n; a < i; a += n) {
				let n = e[a], i = e[a + 1];
				n < s && (s = n), i < c && (c = i), n > t && (t = n), i > r && (r = i);
			}
			l = Math.max(t - s, r - c), l = l === 0 ? 0 : 32767 / l;
		}
		return Rl(a, o, n, s, c, l, 0), o;
	}
	function Il(e, t, n, r, i) {
		let a;
		if (i === fu(e, t, n, r) > 0) for (let i = t; i < n; i += r) a = lu(i / r | 0, e[i], e[i + 1], a);
		else for (let i = n - r; i >= t; i -= r) a = lu(i / r | 0, e[i], e[i + 1], a);
		return a && tu(a, a.next) && (uu(a), a = a.next), a;
	}
	function Ll(e, t) {
		if (!e) return e;
		t ||= e;
		let n = e, r;
		do
			if (r = !1, !n.steiner && (tu(n, n.next) || X$3(n.prev, n, n.next) === 0)) {
				if (uu(n), n = t = n.prev, n === n.next) break;
				r = !0;
			} else n = n.next;
		while (r || n !== t);
		return t;
	}
	function Rl(e, t, n, r, i, a, o) {
		if (!e) return;
		!o && a && Jl(e, r, i, a);
		let s = e;
		for (; e.prev !== e.next;) {
			let c = e.prev, l = e.next;
			if (a ? Bl(e, r, i, a) : zl(e)) t.push(c.i, e.i, l.i), uu(e), e = l.next, s = l.next;
			else if (e = l, e === s) {
				o ? o === 1 ? (e = Vl(Ll(e), t), Rl(e, t, n, r, i, a, 2)) : o === 2 && Hl(e, t, n, r, i, a) : Rl(Ll(e), t, n, r, i, a, 1);
				break;
			}
		}
	}
	function zl(e) {
		let t = e.prev, n = e, r = e.next;
		if (X$3(t, n, r) >= 0) return !1;
		let i = t.x, a = n.x, o = r.x, s = t.y, c = n.y, l = r.y, u = Math.min(i, a, o), d = Math.min(s, c, l), f = Math.max(i, a, o), p = Math.max(s, c, l), m = r.next;
		for (; m !== t;) {
			if (m.x >= u && m.x <= f && m.y >= d && m.y <= p && $l(i, s, a, c, o, l, m.x, m.y) && X$3(m.prev, m, m.next) >= 0) return !1;
			m = m.next;
		}
		return !0;
	}
	function Bl(e, t, n, r) {
		let i = e.prev, a = e, o = e.next;
		if (X$3(i, a, o) >= 0) return !1;
		let s = i.x, c = a.x, l = o.x, u = i.y, d = a.y, f = o.y, p = Math.min(s, c, l), m = Math.min(u, d, f), h = Math.max(s, c, l), g = Math.max(u, d, f), _ = Xl(p, m, t, n, r), v = Xl(h, g, t, n, r), y = e.prevZ, b = e.nextZ;
		for (; y && y.z >= _ && b && b.z <= v;) {
			if (y.x >= p && y.x <= h && y.y >= m && y.y <= g && y !== i && y !== o && $l(s, u, c, d, l, f, y.x, y.y) && X$3(y.prev, y, y.next) >= 0 || (y = y.prevZ, b.x >= p && b.x <= h && b.y >= m && b.y <= g && b !== i && b !== o && $l(s, u, c, d, l, f, b.x, b.y) && X$3(b.prev, b, b.next) >= 0)) return !1;
			b = b.nextZ;
		}
		for (; y && y.z >= _;) {
			if (y.x >= p && y.x <= h && y.y >= m && y.y <= g && y !== i && y !== o && $l(s, u, c, d, l, f, y.x, y.y) && X$3(y.prev, y, y.next) >= 0) return !1;
			y = y.prevZ;
		}
		for (; b && b.z <= v;) {
			if (b.x >= p && b.x <= h && b.y >= m && b.y <= g && b !== i && b !== o && $l(s, u, c, d, l, f, b.x, b.y) && X$3(b.prev, b, b.next) >= 0) return !1;
			b = b.nextZ;
		}
		return !0;
	}
	function Vl(e, t) {
		let n = e;
		do {
			let r = n.prev, i = n.next.next;
			!tu(r, i) && nu(r, n, n.next, i) && ou(r, i) && ou(i, r) && (t.push(r.i, n.i, i.i), uu(n), uu(n.next), n = e = i), n = n.next;
		} while (n !== e);
		return Ll(n);
	}
	function Hl(e, t, n, r, i, a) {
		let o = e;
		do {
			let e = o.next.next;
			for (; e !== o.prev;) {
				if (o.i !== e.i && eu(o, e)) {
					let s = cu(o, e);
					o = Ll(o, o.next), s = Ll(s, s.next), Rl(o, t, n, r, i, a, 0), Rl(s, t, n, r, i, a, 0);
					return;
				}
				e = e.next;
			}
			o = o.next;
		} while (o !== e);
	}
	function Ul(e, t, n, r) {
		let i = [];
		for (let n = 0, a = t.length; n < a; n++) {
			let o = Il(e, t[n] * r, n < a - 1 ? t[n + 1] * r : e.length, r, !1);
			o === o.next && (o.steiner = !0), i.push(Zl(o));
		}
		i.sort(Wl);
		for (let e = 0; e < i.length; e++) n = Gl(i[e], n);
		return n;
	}
	function Wl(e, t) {
		let n = e.x - t.x;
		return n === 0 && (n = e.y - t.y, n === 0 && (n = (e.next.y - e.y) / (e.next.x - e.x) - (t.next.y - t.y) / (t.next.x - t.x))), n;
	}
	function Gl(e, t) {
		let n = Kl(e, t);
		if (!n) return t;
		let r = cu(n, e);
		return Ll(r, r.next), Ll(n, n.next);
	}
	function Kl(e, t) {
		let n = t, r = e.x, i = e.y, a = -1 / 0, o;
		if (tu(e, n)) return n;
		do {
			if (tu(e, n.next)) return n.next;
			if (i <= n.y && i >= n.next.y && n.next.y !== n.y) {
				let e = n.x + (i - n.y) * (n.next.x - n.x) / (n.next.y - n.y);
				if (e <= r && e > a && (a = e, o = n.x < n.next.x ? n : n.next, e === r)) return o;
			}
			n = n.next;
		} while (n !== t);
		if (!o) return null;
		let s = o, c = o.x, l = o.y, u = 1 / 0;
		n = o;
		do {
			if (r >= n.x && n.x >= c && r !== n.x && Ql(i < l ? r : a, i, c, l, i < l ? a : r, i, n.x, n.y)) {
				let t = Math.abs(i - n.y) / (r - n.x);
				ou(n, e) && (t < u || t === u && (n.x > o.x || n.x === o.x && ql(o, n))) && (o = n, u = t);
			}
			n = n.next;
		} while (n !== s);
		return o;
	}
	function ql(e, t) {
		return X$3(e.prev, e, t.prev) < 0 && X$3(t.next, e, e.next) < 0;
	}
	function Jl(e, t, n, r) {
		let i = e;
		do
			i.z === 0 && (i.z = Xl(i.x, i.y, t, n, r)), i.prevZ = i.prev, i.nextZ = i.next, i = i.next;
		while (i !== e);
		i.prevZ.nextZ = null, i.prevZ = null, Yl(i);
	}
	function Yl(e) {
		let t, n = 1;
		do {
			let r = e, i;
			e = null;
			let a = null;
			for (t = 0; r;) {
				t++;
				let o = r, s = 0;
				for (let e = 0; e < n && (s++, o = o.nextZ, o); e++);
				let c = n;
				for (; s > 0 || c > 0 && o;) s !== 0 && (c === 0 || !o || r.z <= o.z) ? (i = r, r = r.nextZ, s--) : (i = o, o = o.nextZ, c--), a ? a.nextZ = i : e = i, i.prevZ = a, a = i;
				r = o;
			}
			a.nextZ = null, n *= 2;
		} while (t > 1);
		return e;
	}
	function Xl(e, t, n, r, i) {
		return e = (e - n) * i | 0, t = (t - r) * i | 0, e = (e | e << 8) & 16711935, e = (e | e << 4) & 252645135, e = (e | e << 2) & 858993459, e = (e | e << 1) & 1431655765, t = (t | t << 8) & 16711935, t = (t | t << 4) & 252645135, t = (t | t << 2) & 858993459, t = (t | t << 1) & 1431655765, e | t << 1;
	}
	function Zl(e) {
		let t = e, n = e;
		do
			(t.x < n.x || t.x === n.x && t.y < n.y) && (n = t), t = t.next;
		while (t !== e);
		return n;
	}
	function Ql(e, t, n, r, i, a, o, s) {
		return (i - o) * (t - s) >= (e - o) * (a - s) && (e - o) * (r - s) >= (n - o) * (t - s) && (n - o) * (a - s) >= (i - o) * (r - s);
	}
	function $l(e, t, n, r, i, a, o, s) {
		return (e !== o || t !== s) && Ql(e, t, n, r, i, a, o, s);
	}
	function eu(e, t) {
		return e.next.i !== t.i && e.prev.i !== t.i && !au(e, t) && (ou(e, t) && ou(t, e) && su(e, t) && (X$3(e.prev, e, t.prev) || X$3(e, t.prev, t)) || tu(e, t) && X$3(e.prev, e, e.next) > 0 && X$3(t.prev, t, t.next) > 0);
	}
	function X$3(e, t, n) {
		return (t.y - e.y) * (n.x - t.x) - (t.x - e.x) * (n.y - t.y);
	}
	function tu(e, t) {
		return e.x === t.x && e.y === t.y;
	}
	function nu(e, t, n, r) {
		let i = iu(X$3(e, t, n)), a = iu(X$3(e, t, r)), o = iu(X$3(n, r, e)), s = iu(X$3(n, r, t));
		return !!(i !== a && o !== s || i === 0 && ru(e, n, t) || a === 0 && ru(e, r, t) || o === 0 && ru(n, e, r) || s === 0 && ru(n, t, r));
	}
	function ru(e, t, n) {
		return t.x <= Math.max(e.x, n.x) && t.x >= Math.min(e.x, n.x) && t.y <= Math.max(e.y, n.y) && t.y >= Math.min(e.y, n.y);
	}
	function iu(e) {
		return e > 0 ? 1 : e < 0 ? -1 : 0;
	}
	function au(e, t) {
		let n = e;
		do {
			if (n.i !== e.i && n.next.i !== e.i && n.i !== t.i && n.next.i !== t.i && nu(n, n.next, e, t)) return !0;
			n = n.next;
		} while (n !== e);
		return !1;
	}
	function ou(e, t) {
		return X$3(e.prev, e, e.next) < 0 ? X$3(e, t, e.next) >= 0 && X$3(e, e.prev, t) >= 0 : X$3(e, t, e.prev) < 0 || X$3(e, e.next, t) < 0;
	}
	function su(e, t) {
		let n = e, r = !1, i = (e.x + t.x) / 2, a = (e.y + t.y) / 2;
		do
			n.y > a != n.next.y > a && n.next.y !== n.y && i < (n.next.x - n.x) * (a - n.y) / (n.next.y - n.y) + n.x && (r = !r), n = n.next;
		while (n !== e);
		return r;
	}
	function cu(e, t) {
		let n = du(e.i, e.x, e.y), r = du(t.i, t.x, t.y), i = e.next, a = t.prev;
		return e.next = t, t.prev = e, n.next = i, i.prev = n, r.next = n, n.prev = r, a.next = r, r.prev = a, r;
	}
	function lu(e, t, n, r) {
		let i = du(e, t, n);
		return r ? (i.next = r.next, i.prev = r, r.next.prev = i, r.next = i) : (i.prev = i, i.next = i), i;
	}
	function uu(e) {
		e.next.prev = e.prev, e.prev.next = e.next, e.prevZ && (e.prevZ.nextZ = e.nextZ), e.nextZ && (e.nextZ.prevZ = e.prevZ);
	}
	function du(e, t, n) {
		return {
			i: e,
			x: t,
			y: n,
			prev: null,
			next: null,
			z: 0,
			prevZ: null,
			nextZ: null,
			steiner: !1
		};
	}
	function fu(e, t, n, r) {
		let i = 0;
		for (let a = t, o = n - r; a < n; a += r) i += (e[o] - e[a]) * (e[a + 1] + e[o + 1]), o = a;
		return i;
	}
	var pu = class {
		static triangulate(e, t, n = 2) {
			return Fl(e, t, n);
		}
	};
	var mu = class mu {
		static area(e) {
			let t = e.length, n = 0;
			for (let r = t - 1, i = 0; i < t; r = i++) n += e[r].x * e[i].y - e[i].x * e[r].y;
			return n * .5;
		}
		static isClockWise(e) {
			return mu.area(e) < 0;
		}
		static triangulateShape(e, t) {
			let n = [], r = [], i = [];
			hu(e), gu(n, e);
			let a = e.length;
			t.forEach(hu);
			for (let e = 0; e < t.length; e++) r.push(a), a += t[e].length, gu(n, t[e]);
			let o = pu.triangulate(n, r);
			for (let e = 0; e < o.length; e += 3) i.push(o.slice(e, e + 3));
			return i;
		}
	};
	function hu(e) {
		let t = e.length;
		t > 2 && e[t - 1].equals(e[0]) && e.pop();
	}
	function gu(e, t) {
		for (let n = 0; n < t.length; n++) e.push(t[n].x), e.push(t[n].y);
	}
	var _u = class _u extends J$3 {
		constructor(e = new Pl([
			new L$2(.5, .5),
			new L$2(-.5, .5),
			new L$2(-.5, -.5),
			new L$2(.5, -.5)
		]), t = {}) {
			super(), this.type = `ExtrudeGeometry`, this.parameters = {
				shapes: e,
				options: t
			}, e = Array.isArray(e) ? e : [e];
			let n = this, r = [], i = [];
			for (let t = 0, n = e.length; t < n; t++) {
				let n = e[t];
				a(n);
			}
			this.setAttribute(`position`, new K$2(r, 3)), this.setAttribute(`uv`, new K$2(i, 2)), this.computeVertexNormals();
			function a(e) {
				let a = [], o = t.curveSegments === void 0 ? 12 : t.curveSegments, s = t.steps === void 0 ? 1 : t.steps, c = t.depth === void 0 ? 1 : t.depth, l = t.bevelEnabled === void 0 || t.bevelEnabled, u = t.bevelThickness === void 0 ? .2 : t.bevelThickness, d = t.bevelSize === void 0 ? u - .1 : t.bevelSize, f = t.bevelOffset === void 0 ? 0 : t.bevelOffset, p = t.bevelSegments === void 0 ? 3 : t.bevelSegments, m = t.extrudePath, h = t.UVGenerator === void 0 ? vu : t.UVGenerator, g, _ = !1, v, y, b, x;
				if (m) {
					g = m.getSpacedPoints(s), _ = !0, l = !1;
					let e = m.isCatmullRomCurve3 ? m.closed : !1;
					v = m.computeFrenetFrames(s, e), y = new R$3(), b = new R$3(), x = new R$3();
				}
				l || (p = 0, u = 0, d = 0, f = 0);
				let S = e.extractPoints(o), C = S.shape, w = S.holes;
				!mu.isClockWise(C) && (C = C.reverse());
				for (let e = 0, t = w.length; e < t; e++) {
					let t = w[e];
					mu.isClockWise(t) && (w[e] = t.reverse());
				}
				function T(e) {
					let t = e[0];
					for (let n = 1; n <= e.length; n++) {
						let r = n % e.length, i = e[r], a = i.x - t.x, o = i.y - t.y, s = a * a + o * o, c = Math.max(Math.abs(i.x), Math.abs(i.y), Math.abs(t.x), Math.abs(t.y));
						s <= 10000000000000001e-36 * c * c ? (e.splice(r, 1), n--) : t = i;
					}
				}
				T(C), w.forEach(T);
				let E = w.length, D = C;
				for (let e = 0; e < E; e++) {
					let t = w[e];
					C = C.concat(t);
				}
				function O(e, t, n) {
					return t || P$2(`ExtrudeGeometry: vec does not exist`), e.clone().addScaledVector(t, n);
				}
				let k = C.length;
				function A(e, t, n) {
					let r, i, a, o = e.x - t.x, s = e.y - t.y, c = n.x - e.x, l = n.y - e.y, u = o * o + s * s, d = o * l - s * c;
					if (Math.abs(d) > 2 ** -52) {
						let d = Math.sqrt(u), f = Math.sqrt(c * c + l * l), p = t.x - s / d, m = t.y + o / d, h = n.x - l / f, g = n.y + c / f, _ = ((h - p) * l - (g - m) * c) / (o * l - s * c);
						r = p + o * _ - e.x, i = m + s * _ - e.y;
						let v = r * r + i * i;
						if (v <= 2) return new L$2(r, i);
						a = Math.sqrt(v / 2);
					} else {
						let e = !1;
						o > 2 ** -52 ? c > 2 ** -52 && (e = !0) : o < -(2 ** -52) ? c < -(2 ** -52) && (e = !0) : Math.sign(s) === Math.sign(l) && (e = !0), e ? (r = -s, i = o, a = Math.sqrt(u)) : (r = o, i = s, a = Math.sqrt(u / 2));
					}
					return new L$2(r / a, i / a);
				}
				let j = [];
				for (let e = 0, t = D.length, n = t - 1, r = e + 1; e < t; e++, n++, r++) n === t && (n = 0), r === t && (r = 0), j[e] = A(D[e], D[n], D[r]);
				let ee = [], M, te = j.concat();
				for (let e = 0, t = E; e < t; e++) {
					let t = w[e];
					M = [];
					for (let e = 0, n = t.length, r = n - 1, i = e + 1; e < n; e++, r++, i++) r === n && (r = 0), i === n && (i = 0), M[e] = A(t[e], t[r], t[i]);
					ee.push(M), te = te.concat(M);
				}
				let ne;
				if (p === 0) ne = mu.triangulateShape(D, w);
				else {
					let e = [], t = [];
					for (let n = 0; n < p; n++) {
						let r = n / p, i = u * Math.cos(r * Math.PI / 2), a = d * Math.sin(r * Math.PI / 2) + f;
						for (let t = 0, n = D.length; t < n; t++) {
							let n = O(D[t], j[t], a);
							ce(n.x, n.y, -i), r === 0 && e.push(n);
						}
						for (let e = 0, n = E; e < n; e++) {
							let n = w[e];
							M = ee[e];
							let o = [];
							for (let e = 0, t = n.length; e < t; e++) {
								let t = O(n[e], M[e], a);
								ce(t.x, t.y, -i), r === 0 && o.push(t);
							}
							r === 0 && t.push(o);
						}
					}
					ne = mu.triangulateShape(e, t);
				}
				let re = ne.length, ie = d + f;
				for (let e = 0; e < k; e++) {
					let t = l ? O(C[e], te[e], ie) : C[e];
					_ ? (b.copy(v.normals[0]).multiplyScalar(t.x), y.copy(v.binormals[0]).multiplyScalar(t.y), x.copy(g[0]).add(b).add(y), ce(x.x, x.y, x.z)) : ce(t.x, t.y, 0);
				}
				for (let e = 1; e <= s; e++) for (let t = 0; t < k; t++) {
					let n = l ? O(C[t], te[t], ie) : C[t];
					_ ? (b.copy(v.normals[e]).multiplyScalar(n.x), y.copy(v.binormals[e]).multiplyScalar(n.y), x.copy(g[e]).add(b).add(y), ce(x.x, x.y, x.z)) : ce(n.x, n.y, c / s * e);
				}
				for (let e = p - 1; e >= 0; e--) {
					let t = e / p, n = u * Math.cos(t * Math.PI / 2), r = d * Math.sin(t * Math.PI / 2) + f;
					for (let e = 0, t = D.length; e < t; e++) {
						let t = O(D[e], j[e], r);
						ce(t.x, t.y, c + n);
					}
					for (let e = 0, t = w.length; e < t; e++) {
						let t = w[e];
						M = ee[e];
						for (let e = 0, i = t.length; e < i; e++) {
							let i = O(t[e], M[e], r);
							_ ? ce(i.x, i.y + g[s - 1].y, g[s - 1].x + n) : ce(i.x, i.y, c + n);
						}
					}
				}
				ae(), oe();
				function ae() {
					let e = r.length / 3;
					if (l) {
						let e = 0, t = k * e;
						for (let e = 0; e < re; e++) {
							let n = ne[e];
							le(n[2] + t, n[1] + t, n[0] + t);
						}
						e = s + p * 2, t = k * e;
						for (let e = 0; e < re; e++) {
							let n = ne[e];
							le(n[0] + t, n[1] + t, n[2] + t);
						}
					} else {
						for (let e = 0; e < re; e++) {
							let t = ne[e];
							le(t[2], t[1], t[0]);
						}
						for (let e = 0; e < re; e++) {
							let t = ne[e];
							le(t[0] + k * s, t[1] + k * s, t[2] + k * s);
						}
					}
					n.addGroup(e, r.length / 3 - e, 0);
				}
				function oe() {
					let e = r.length / 3, t = 0;
					se(D, t), t += D.length;
					for (let e = 0, n = w.length; e < n; e++) {
						let n = w[e];
						se(n, t), t += n.length;
					}
					n.addGroup(e, r.length / 3 - e, 1);
				}
				function se(e, t) {
					let n = e.length;
					for (; --n >= 0;) {
						let r = n, i = n - 1;
						i < 0 && (i = e.length - 1);
						for (let e = 0, n = s + p * 2; e < n; e++) {
							let n = k * e, a = k * (e + 1);
							ue(t + r + n, t + i + n, t + i + a, t + r + a);
						}
					}
				}
				function ce(e, t, n) {
					a.push(e), a.push(t), a.push(n);
				}
				function le(e, t, i) {
					de(e), de(t), de(i);
					let a = r.length / 3, o = h.generateTopUV(n, r, a - 3, a - 2, a - 1);
					fe(o[0]), fe(o[1]), fe(o[2]);
				}
				function ue(e, t, i, a) {
					de(e), de(t), de(a), de(t), de(i), de(a);
					let o = r.length / 3, s = h.generateSideWallUV(n, r, o - 6, o - 3, o - 2, o - 1);
					fe(s[0]), fe(s[1]), fe(s[3]), fe(s[1]), fe(s[2]), fe(s[3]);
				}
				function de(e) {
					r.push(a[e * 3 + 0]), r.push(a[e * 3 + 1]), r.push(a[e * 3 + 2]);
				}
				function fe(e) {
					i.push(e.x), i.push(e.y);
				}
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		toJSON() {
			let e = super.toJSON(), t = this.parameters.shapes, n = this.parameters.options;
			return yu(t, n, e);
		}
		static fromJSON(e, t) {
			let n = [];
			for (let r = 0, i = e.shapes.length; r < i; r++) {
				let i = t[e.shapes[r]];
				n.push(i);
			}
			let r = e.options.extrudePath;
			return r !== void 0 && (e.options.extrudePath = new jl[r.type]().fromJSON(r)), new _u(n, e.options);
		}
	};
	var vu = {
		generateTopUV: function(e, t, n, r, i) {
			let a = t[n * 3], o = t[n * 3 + 1], s = t[r * 3], c = t[r * 3 + 1], l = t[i * 3], u = t[i * 3 + 1];
			return [
				new L$2(a, o),
				new L$2(s, c),
				new L$2(l, u)
			];
		},
		generateSideWallUV: function(e, t, n, r, i, a) {
			let o = t[n * 3], s = t[n * 3 + 1], c = t[n * 3 + 2], l = t[r * 3], u = t[r * 3 + 1], d = t[r * 3 + 2], f = t[i * 3], p = t[i * 3 + 1], m = t[i * 3 + 2], h = t[a * 3], g = t[a * 3 + 1], _ = t[a * 3 + 2];
			return Math.abs(s - u) < Math.abs(o - l) ? [
				new L$2(o, 1 - c),
				new L$2(l, 1 - d),
				new L$2(f, 1 - m),
				new L$2(h, 1 - _)
			] : [
				new L$2(s, 1 - c),
				new L$2(u, 1 - d),
				new L$2(p, 1 - m),
				new L$2(g, 1 - _)
			];
		}
	};
	function yu(e, t, n) {
		if (n.shapes = [], Array.isArray(e)) for (let t = 0, r = e.length; t < r; t++) {
			let r = e[t];
			n.shapes.push(r.uuid);
		}
		else n.shapes.push(e.uuid);
		return n.options = Object.assign({}, t), t.extrudePath !== void 0 && (n.options.extrudePath = t.extrudePath.toJSON()), n;
	}
	var bu = class bu extends Zc {
		constructor(e = 1, t = 0) {
			let n = (1 + Math.sqrt(5)) / 2, r = [
				-1,
				n,
				0,
				1,
				n,
				0,
				-1,
				-n,
				0,
				1,
				-n,
				0,
				0,
				-1,
				n,
				0,
				1,
				n,
				0,
				-1,
				-n,
				0,
				1,
				-n,
				n,
				0,
				-1,
				n,
				0,
				1,
				-n,
				0,
				-1,
				-n,
				0,
				1
			];
			super(r, [
				0,
				11,
				5,
				0,
				5,
				1,
				0,
				1,
				7,
				0,
				7,
				10,
				0,
				10,
				11,
				1,
				5,
				9,
				5,
				11,
				4,
				11,
				10,
				2,
				10,
				7,
				6,
				7,
				1,
				8,
				3,
				9,
				4,
				3,
				4,
				2,
				3,
				2,
				6,
				3,
				6,
				8,
				3,
				8,
				9,
				4,
				9,
				5,
				2,
				4,
				11,
				6,
				2,
				10,
				8,
				6,
				7,
				9,
				8,
				1
			], e, t), this.type = `IcosahedronGeometry`, this.parameters = {
				radius: e,
				detail: t
			};
		}
		static fromJSON(e) {
			return new bu(e.radius, e.detail);
		}
	};
	var xu = class xu extends J$3 {
		constructor(e = [
			new L$2(0, -.5),
			new L$2(.5, 0),
			new L$2(0, .5)
		], t = 12, n = 0, r = Math.PI * 2) {
			super(), this.type = `LatheGeometry`, this.parameters = {
				points: e,
				segments: t,
				phiStart: n,
				phiLength: r
			}, t = Math.floor(t), r = I$2(r, 0, Math.PI * 2);
			let i = [], a = [], o = [], s = [], c = [], l = 1 / t, u = new R$3(), d = new L$2(), f = new R$3(), p = new R$3(), m = new R$3(), h = 0, g = 0;
			for (let t = 0; t <= e.length - 1; t++) switch (t) {
				case 0:
					h = e[t + 1].x - e[t].x, g = e[t + 1].y - e[t].y, f.x = g * 1, f.y = -h, f.z = g * 0, m.copy(f), f.normalize(), s.push(f.x, f.y, f.z);
					break;
				case e.length - 1:
					m.normalize(), s.push(m.x, m.y, m.z);
					break;
				default: h = e[t + 1].x - e[t].x, g = e[t + 1].y - e[t].y, f.x = g * 1, f.y = -h, f.z = g * 0, p.copy(f), f.x += m.x, f.y += m.y, f.z += m.z, f.normalize(), s.push(f.x, f.y, f.z), m.copy(p);
			}
			for (let i = 0; i <= t; i++) {
				let f = n + i * l * r, p = Math.sin(f), m = Math.cos(f);
				for (let n = 0; n <= e.length - 1; n++) {
					u.x = e[n].x * p, u.y = e[n].y, u.z = e[n].x * m, a.push(u.x, u.y, u.z), d.x = i / t, d.y = n / (e.length - 1), o.push(d.x, d.y);
					let r = s[3 * n + 0] * p, l = s[3 * n + 1], f = s[3 * n + 0] * m;
					c.push(r, l, f);
				}
			}
			for (let n = 0; n < t; n++) for (let t = 0; t < e.length - 1; t++) {
				let r = t + n * e.length, a = r, o = r + e.length, s = r + e.length + 1, c = r + 1;
				i.push(a, o, c), i.push(s, c, o);
			}
			this.setIndex(i), this.setAttribute(`position`, new K$2(a, 3)), this.setAttribute(`uv`, new K$2(o, 2)), this.setAttribute(`normal`, new K$2(c, 3));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new xu(e.points, e.segments, e.phiStart, e.phiLength);
		}
	};
	var Su = class Su extends Zc {
		constructor(e = 1, t = 0) {
			super([
				1,
				0,
				0,
				-1,
				0,
				0,
				0,
				1,
				0,
				0,
				-1,
				0,
				0,
				0,
				1,
				0,
				0,
				-1
			], [
				0,
				2,
				4,
				0,
				4,
				3,
				0,
				3,
				5,
				0,
				5,
				2,
				1,
				2,
				5,
				1,
				5,
				3,
				1,
				3,
				4,
				1,
				4,
				2
			], e, t), this.type = `OctahedronGeometry`, this.parameters = {
				radius: e,
				detail: t
			};
		}
		static fromJSON(e) {
			return new Su(e.radius, e.detail);
		}
	};
	var Cu = class Cu extends J$3 {
		constructor(e = 1, t = 1, n = 1, r = 1) {
			super(), this.type = `PlaneGeometry`, this.parameters = {
				width: e,
				height: t,
				widthSegments: n,
				heightSegments: r
			};
			let i = e / 2, a = t / 2, o = Math.floor(n), s = Math.floor(r), c = o + 1, l = s + 1, u = e / o, d = t / s, f = [], p = [], m = [], h = [];
			for (let e = 0; e < l; e++) {
				let t = e * d - a;
				for (let n = 0; n < c; n++) {
					let r = n * u - i;
					p.push(r, -t, 0), m.push(0, 0, 1), h.push(n / o), h.push(1 - e / s);
				}
			}
			for (let e = 0; e < s; e++) for (let t = 0; t < o; t++) {
				let n = t + c * e, r = t + c * (e + 1), i = t + 1 + c * (e + 1), a = t + 1 + c * e;
				f.push(n, r, a), f.push(r, i, a);
			}
			this.setIndex(f), this.setAttribute(`position`, new K$2(p, 3)), this.setAttribute(`normal`, new K$2(m, 3)), this.setAttribute(`uv`, new K$2(h, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Cu(e.width, e.height, e.widthSegments, e.heightSegments);
		}
	};
	var wu = class wu extends J$3 {
		constructor(e = .5, t = 1, n = 32, r = 1, i = 0, a = Math.PI * 2) {
			super(), this.type = `RingGeometry`, this.parameters = {
				innerRadius: e,
				outerRadius: t,
				thetaSegments: n,
				phiSegments: r,
				thetaStart: i,
				thetaLength: a
			}, n = Math.max(3, n), r = Math.max(1, r);
			let o = [], s = [], c = [], l = [], u = e, d = (t - e) / r, f = new R$3(), p = new L$2();
			for (let e = 0; e <= r; e++) {
				for (let e = 0; e <= n; e++) {
					let r = i + e / n * a;
					f.x = u * Math.cos(r), f.y = u * Math.sin(r), s.push(f.x, f.y, f.z), c.push(0, 0, 1), p.x = (f.x / t + 1) / 2, p.y = (f.y / t + 1) / 2, l.push(p.x, p.y);
				}
				u += d;
			}
			for (let e = 0; e < r; e++) {
				let t = e * (n + 1);
				for (let e = 0; e < n; e++) {
					let r = e + t, i = r, a = r + n + 1, s = r + n + 2, c = r + 1;
					o.push(i, a, c), o.push(a, s, c);
				}
			}
			this.setIndex(o), this.setAttribute(`position`, new K$2(s, 3)), this.setAttribute(`normal`, new K$2(c, 3)), this.setAttribute(`uv`, new K$2(l, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new wu(e.innerRadius, e.outerRadius, e.thetaSegments, e.phiSegments, e.thetaStart, e.thetaLength);
		}
	};
	var Tu = class Tu extends J$3 {
		constructor(e = new Pl([
			new L$2(0, .5),
			new L$2(-.5, -.5),
			new L$2(.5, -.5)
		]), t = 12) {
			super(), this.type = `ShapeGeometry`, this.parameters = {
				shapes: e,
				curveSegments: t
			};
			let n = [], r = [], i = [], a = [], o = 0, s = 0;
			if (Array.isArray(e) === !1) c(e);
			else for (let t = 0; t < e.length; t++) c(e[t]), this.addGroup(o, s, t), o += s, s = 0;
			this.setIndex(n), this.setAttribute(`position`, new K$2(r, 3)), this.setAttribute(`normal`, new K$2(i, 3)), this.setAttribute(`uv`, new K$2(a, 2));
			function c(e) {
				let o = r.length / 3, c = e.extractPoints(t), l = c.shape, u = c.holes;
				mu.isClockWise(l) === !1 && (l = l.reverse());
				for (let e = 0, t = u.length; e < t; e++) {
					let t = u[e];
					mu.isClockWise(t) === !0 && (u[e] = t.reverse());
				}
				let d = mu.triangulateShape(l, u);
				for (let e = 0, t = u.length; e < t; e++) {
					let t = u[e];
					l = l.concat(t);
				}
				for (let e = 0, t = l.length; e < t; e++) {
					let t = l[e];
					r.push(t.x, t.y, 0), i.push(0, 0, 1), a.push(t.x, t.y);
				}
				for (let e = 0, t = d.length; e < t; e++) {
					let t = d[e], r = t[0] + o, i = t[1] + o, a = t[2] + o;
					n.push(r, i, a), s += 3;
				}
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		toJSON() {
			let e = super.toJSON(), t = this.parameters.shapes;
			return Eu(t, e);
		}
		static fromJSON(e, t) {
			let n = [];
			for (let r = 0, i = e.shapes.length; r < i; r++) {
				let i = t[e.shapes[r]];
				n.push(i);
			}
			return new Tu(n, e.curveSegments);
		}
	};
	function Eu(e, t) {
		if (t.shapes = [], Array.isArray(e)) for (let n = 0, r = e.length; n < r; n++) {
			let r = e[n];
			t.shapes.push(r.uuid);
		}
		else t.shapes.push(e.uuid);
		return t;
	}
	var Du = class Du extends J$3 {
		constructor(e = 1, t = 32, n = 16, r = 0, i = Math.PI * 2, a = 0, o = Math.PI) {
			super(), this.type = `SphereGeometry`, this.parameters = {
				radius: e,
				widthSegments: t,
				heightSegments: n,
				phiStart: r,
				phiLength: i,
				thetaStart: a,
				thetaLength: o
			}, t = Math.max(3, Math.floor(t)), n = Math.max(2, Math.floor(n));
			let s = Math.min(a + o, Math.PI), c = 0, l = [], u = new R$3(), d = new R$3(), f = [], p = [], m = [], h = [];
			for (let f = 0; f <= n; f++) {
				let g = [], _ = f / n, v = a + _ * o, y = e * Math.cos(v), b = Math.sqrt(e * e - y * y), x = 0;
				f === 0 && a === 0 ? x = .5 / t : f === n && s === Math.PI && (x = -.5 / t);
				for (let e = 0; e <= t; e++) {
					let n = e / t, a = r + n * i;
					u.x = -b * Math.cos(a), u.y = y, u.z = b * Math.sin(a), p.push(u.x, u.y, u.z), d.copy(u).normalize(), m.push(d.x, d.y, d.z), h.push(n + x, 1 - _), g.push(c++);
				}
				l.push(g);
			}
			for (let e = 0; e < n; e++) for (let r = 0; r < t; r++) {
				let t = l[e][r + 1], i = l[e][r], o = l[e + 1][r], c = l[e + 1][r + 1];
				(e !== 0 || a > 0) && f.push(t, i, c), (e !== n - 1 || s < Math.PI) && f.push(i, o, c);
			}
			this.setIndex(f), this.setAttribute(`position`, new K$2(p, 3)), this.setAttribute(`normal`, new K$2(m, 3)), this.setAttribute(`uv`, new K$2(h, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Du(e.radius, e.widthSegments, e.heightSegments, e.phiStart, e.phiLength, e.thetaStart, e.thetaLength);
		}
	};
	var Ou = class Ou extends Zc {
		constructor(e = 1, t = 0) {
			super([
				1,
				1,
				1,
				-1,
				-1,
				1,
				-1,
				1,
				-1,
				1,
				-1,
				-1
			], [
				2,
				1,
				0,
				0,
				3,
				2,
				1,
				3,
				0,
				2,
				3,
				1
			], e, t), this.type = `TetrahedronGeometry`, this.parameters = {
				radius: e,
				detail: t
			};
		}
		static fromJSON(e) {
			return new Ou(e.radius, e.detail);
		}
	};
	var ku = class ku extends J$3 {
		constructor(e = 1, t = .4, n = 12, r = 48, i = Math.PI * 2, a = 0, o = Math.PI * 2) {
			super(), this.type = `TorusGeometry`, this.parameters = {
				radius: e,
				tube: t,
				radialSegments: n,
				tubularSegments: r,
				arc: i,
				thetaStart: a,
				thetaLength: o
			}, n = Math.floor(n), r = Math.floor(r);
			let s = [], c = [], l = [], u = [], d = new R$3(), f = new R$3(), p = new R$3();
			for (let s = 0; s <= n; s++) {
				let m = a + s / n * o;
				for (let a = 0; a <= r; a++) {
					let o = a / r * i;
					f.x = (e + t * Math.cos(m)) * Math.cos(o), f.y = (e + t * Math.cos(m)) * Math.sin(o), f.z = t * Math.sin(m), c.push(f.x, f.y, f.z), d.x = e * Math.cos(o), d.y = e * Math.sin(o), p.subVectors(f, d).normalize(), l.push(p.x, p.y, p.z), u.push(a / r), u.push(s / n);
				}
			}
			for (let e = 1; e <= n; e++) for (let t = 1; t <= r; t++) {
				let n = (r + 1) * e + t - 1, i = (r + 1) * (e - 1) + t - 1, a = (r + 1) * (e - 1) + t, o = (r + 1) * e + t;
				s.push(n, i, o), s.push(i, a, o);
			}
			this.setIndex(s), this.setAttribute(`position`, new K$2(c, 3)), this.setAttribute(`normal`, new K$2(l, 3)), this.setAttribute(`uv`, new K$2(u, 2));
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new ku(e.radius, e.tube, e.radialSegments, e.tubularSegments, e.arc, e.thetaStart, e.thetaLength);
		}
	};
	var Au = class Au extends J$3 {
		constructor(e = 1, t = .4, n = 64, r = 8, i = 2, a = 3) {
			super(), this.type = `TorusKnotGeometry`, this.parameters = {
				radius: e,
				tube: t,
				tubularSegments: n,
				radialSegments: r,
				p: i,
				q: a
			}, n = Math.floor(n), r = Math.floor(r);
			let o = [], s = [], c = [], l = [], u = new R$3(), d = new R$3(), f = new R$3(), p = new R$3(), m = new R$3(), h = new R$3(), g = new R$3();
			for (let o = 0; o <= n; ++o) {
				let v = o / n * i * Math.PI * 2;
				_(v, i, a, e, f), _(v + .01, i, a, e, p), h.subVectors(p, f), g.addVectors(p, f), m.crossVectors(h, g), g.crossVectors(m, h), m.normalize(), g.normalize();
				for (let e = 0; e <= r; ++e) {
					let i = e / r * Math.PI * 2, a = -t * Math.cos(i), p = t * Math.sin(i);
					u.x = f.x + (a * g.x + p * m.x), u.y = f.y + (a * g.y + p * m.y), u.z = f.z + (a * g.z + p * m.z), s.push(u.x, u.y, u.z), d.subVectors(u, f).normalize(), c.push(d.x, d.y, d.z), l.push(o / n), l.push(e / r);
				}
			}
			for (let e = 1; e <= n; e++) for (let t = 1; t <= r; t++) {
				let n = (r + 1) * (e - 1) + (t - 1), i = (r + 1) * e + (t - 1), a = (r + 1) * e + t, s = (r + 1) * (e - 1) + t;
				o.push(n, i, s), o.push(i, a, s);
			}
			this.setIndex(o), this.setAttribute(`position`, new K$2(s, 3)), this.setAttribute(`normal`, new K$2(c, 3)), this.setAttribute(`uv`, new K$2(l, 2));
			function _(e, t, n, r, i) {
				let a = Math.cos(e), o = Math.sin(e), s = n / t * e, c = Math.cos(s);
				i.x = r * (2 + c) * .5 * a, i.y = r * (2 + c) * o * .5, i.z = r * Math.sin(s) * .5;
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
		static fromJSON(e) {
			return new Au(e.radius, e.tube, e.tubularSegments, e.radialSegments, e.p, e.q);
		}
	};
	var ju = class ju extends J$3 {
		constructor(e = new kl(new R$3(-1, -1, 0), new R$3(-1, 1, 0), new R$3(1, 1, 0)), t = 64, n = 1, r = 8, i = !1) {
			super(), this.type = `TubeGeometry`, this.parameters = {
				path: e,
				tubularSegments: t,
				radius: n,
				radialSegments: r,
				closed: i
			};
			let a = e.computeFrenetFrames(t, i);
			this.tangents = a.tangents, this.normals = a.normals, this.binormals = a.binormals;
			let o = new R$3(), s = new R$3(), c = new L$2(), l = new R$3(), u = [], d = [], f = [], p = [];
			m(), this.setIndex(p), this.setAttribute(`position`, new K$2(u, 3)), this.setAttribute(`normal`, new K$2(d, 3)), this.setAttribute(`uv`, new K$2(f, 2));
			function m() {
				for (let e = 0; e < t; e++) h(e);
				h(i === !1 ? t : 0), _(), g();
			}
			function h(i) {
				l = e.getPointAt(i / t, l);
				let c = a.normals[i], f = a.binormals[i];
				for (let e = 0; e <= r; e++) {
					let t = e / r * Math.PI * 2, i = Math.sin(t), a = -Math.cos(t);
					s.x = a * c.x + i * f.x, s.y = a * c.y + i * f.y, s.z = a * c.z + i * f.z, s.normalize(), d.push(s.x, s.y, s.z), o.x = l.x + n * s.x, o.y = l.y + n * s.y, o.z = l.z + n * s.z, u.push(o.x, o.y, o.z);
				}
			}
			function g() {
				for (let e = 1; e <= t; e++) for (let t = 1; t <= r; t++) {
					let n = (r + 1) * (e - 1) + (t - 1), i = (r + 1) * e + (t - 1), a = (r + 1) * e + t, o = (r + 1) * (e - 1) + t;
					p.push(n, i, o), p.push(i, a, o);
				}
			}
			function _() {
				for (let e = 0; e <= t; e++) for (let n = 0; n <= r; n++) c.x = e / t, c.y = n / r, f.push(c.x, c.y);
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this.tangents = e.tangents, this.normals = e.normals, this.binormals = e.binormals, this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.path = this.parameters.path.toJSON(), e;
		}
		static fromJSON(e) {
			return new ju(new jl[e.path.type]().fromJSON(e.path), e.tubularSegments, e.radius, e.radialSegments, e.closed);
		}
	};
	var Mu = class extends J$3 {
		constructor(e = null) {
			if (super(), this.type = `WireframeGeometry`, this.parameters = { geometry: e }, e !== null) {
				let t = [], n = /* @__PURE__ */ new Set(), r = new R$3(), i = new R$3();
				if (e.index !== null) {
					let a = e.attributes.position, o = e.index, s = e.groups;
					s.length === 0 && (s = [{
						start: 0,
						count: o.count,
						materialIndex: 0
					}]);
					for (let e = 0, c = s.length; e < c; ++e) {
						let c = s[e], l = c.start, u = c.count;
						for (let e = l, s = Math.min(o.count, l + u); e < s; e += 3) for (let s = 0; s < 3; s++) {
							let c = o.getX(e + s), l = o.getX(e + (s + 1) % 3);
							r.fromBufferAttribute(a, c), i.fromBufferAttribute(a, l), Nu(r, i, n) === !0 && (t.push(r.x, r.y, r.z), t.push(i.x, i.y, i.z));
						}
					}
				} else {
					let a = e.attributes.position;
					for (let e = 0, o = a.count / 3; e < o; e++) for (let o = 0; o < 3; o++) {
						let s = 3 * e + o, c = 3 * e + (o + 1) % 3;
						r.fromBufferAttribute(a, s), i.fromBufferAttribute(a, c), Nu(r, i, n) === !0 && (t.push(r.x, r.y, r.z), t.push(i.x, i.y, i.z));
					}
				}
				this.setAttribute(`position`, new K$2(t, 3));
			}
		}
		copy(e) {
			return super.copy(e), this.parameters = Object.assign({}, e.parameters), this;
		}
	};
	function Nu(e, t, n) {
		let r = `${e.x},${e.y},${e.z}-${t.x},${t.y},${t.z}`, i = `${t.x},${t.y},${t.z}-${e.x},${e.y},${e.z}`;
		return n.has(r) === !0 || n.has(i) === !0 ? !1 : (n.add(r), n.add(i), !0);
	}
	Object.freeze({
		__proto__: null,
		BoxGeometry: Kc,
		CapsuleGeometry: qc,
		CircleGeometry: Jc,
		ConeGeometry: Xc,
		CylinderGeometry: Yc,
		DodecahedronGeometry: Qc,
		EdgesGeometry: rl,
		ExtrudeGeometry: _u,
		IcosahedronGeometry: bu,
		LatheGeometry: xu,
		OctahedronGeometry: Su,
		PlaneGeometry: Cu,
		PolyhedronGeometry: Zc,
		RingGeometry: wu,
		ShapeGeometry: Tu,
		SphereGeometry: Du,
		TetrahedronGeometry: Ou,
		TorusGeometry: ku,
		TorusKnotGeometry: Au,
		TubeGeometry: ju,
		WireframeGeometry: Mu
	});
	var Ku = class extends Y$3 {
		constructor(e) {
			super(), this.isMeshStandardMaterial = !0, this.type = `MeshStandardMaterial`, this.defines = { STANDARD: `` }, this.color = new U$3(16777215), this.roughness = 1, this.metalness = 0, this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.emissive = new U$3(0), this.emissiveIntensity = 1, this.emissiveMap = null, this.bumpMap = null, this.bumpScale = 1, this.normalMap = null, this.normalMapType = 0, this.normalScale = new L$2(1, 1), this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.roughnessMap = null, this.metalnessMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Hi(), this.envMapIntensity = 1, this.wireframe = !1, this.wireframeLinewidth = 1, this.wireframeLinecap = `round`, this.wireframeLinejoin = `round`, this.flatShading = !1, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.defines = { STANDARD: `` }, this.color.copy(e.color), this.roughness = e.roughness, this.metalness = e.metalness, this.map = e.map, this.lightMap = e.lightMap, this.lightMapIntensity = e.lightMapIntensity, this.aoMap = e.aoMap, this.aoMapIntensity = e.aoMapIntensity, this.emissive.copy(e.emissive), this.emissiveMap = e.emissiveMap, this.emissiveIntensity = e.emissiveIntensity, this.bumpMap = e.bumpMap, this.bumpScale = e.bumpScale, this.normalMap = e.normalMap, this.normalMapType = e.normalMapType, this.normalScale.copy(e.normalScale), this.displacementMap = e.displacementMap, this.displacementScale = e.displacementScale, this.displacementBias = e.displacementBias, this.roughnessMap = e.roughnessMap, this.metalnessMap = e.metalnessMap, this.alphaMap = e.alphaMap, this.envMap = e.envMap, this.envMapRotation.copy(e.envMapRotation), this.envMapIntensity = e.envMapIntensity, this.wireframe = e.wireframe, this.wireframeLinewidth = e.wireframeLinewidth, this.wireframeLinecap = e.wireframeLinecap, this.wireframeLinejoin = e.wireframeLinejoin, this.flatShading = e.flatShading, this.fog = e.fog, this;
		}
	};
	var qu = class extends Ku {
		constructor(e) {
			super(), this.isMeshPhysicalMaterial = !0, this.defines = {
				STANDARD: ``,
				PHYSICAL: ``
			}, this.type = `MeshPhysicalMaterial`, this.anisotropyRotation = 0, this.anisotropyMap = null, this.clearcoatMap = null, this.clearcoatRoughness = 0, this.clearcoatRoughnessMap = null, this.clearcoatNormalScale = new L$2(1, 1), this.clearcoatNormalMap = null, this.diffuseRoughnessMap = null, this.ior = 1.5, this.iridescenceMap = null, this.iridescenceIOR = 1.3, this.iridescenceThicknessMinimum = 100, this.iridescenceThicknessMaximum = 400, this.iridescenceThicknessMap = null, this.sheenColor = new U$3(0), this.sheenColorMap = null, this.sheenRoughness = 1, this.sheenRoughnessMap = null, this.transmissionMap = null, this.thickness = 0, this.thicknessMap = null, this.attenuationDistance = 1 / 0, this.attenuationColor = new U$3(1, 1, 1), this.specularIntensity = 1, this.specularIntensityMap = null, this.specularColor = new U$3(1, 1, 1), this.specularColorMap = null, this._anisotropy = 0, this._clearcoat = 0, this._diffuseRoughness = 0, this._dispersion = 0, this._iridescence = 0, this._retroreflectivity = 0, this._sheen = 0, this._transmission = 0, this.setValues(e);
		}
		get anisotropy() {
			return this._anisotropy;
		}
		set anisotropy(e) {
			this._anisotropy > 0 != e > 0 && this.version++, this._anisotropy = e;
		}
		get clearcoat() {
			return this._clearcoat;
		}
		set clearcoat(e) {
			this._clearcoat > 0 != e > 0 && this.version++, this._clearcoat = e;
		}
		get diffuseRoughness() {
			return this._diffuseRoughness;
		}
		set diffuseRoughness(e) {
			this._diffuseRoughness > 0 != e > 0 && this.version++, this._diffuseRoughness = e;
		}
		get iridescence() {
			return this._iridescence;
		}
		set iridescence(e) {
			this._iridescence > 0 != e > 0 && this.version++, this._iridescence = e;
		}
		get dispersion() {
			return this._dispersion;
		}
		set dispersion(e) {
			this._dispersion > 0 != e > 0 && this.version++, this._dispersion = e;
		}
		get reflectivity() {
			return I$2(2.5 * (this.ior - 1) / (this.ior + 1), 0, 1);
		}
		set reflectivity(e) {
			this.ior = (1 + .4 * e) / (1 - .4 * e);
		}
		get retroreflectivity() {
			return this._retroreflectivity;
		}
		set retroreflectivity(e) {
			this._retroreflectivity > 0 != e > 0 && this.version++, this._retroreflectivity = e;
		}
		get sheen() {
			return this._sheen;
		}
		set sheen(e) {
			this._sheen > 0 != e > 0 && this.version++, this._sheen = e;
		}
		get transmission() {
			return this._transmission;
		}
		set transmission(e) {
			this._transmission > 0 != e > 0 && this.version++, this._transmission = e;
		}
		get iridescenceThicknessRange() {
			return jr(`MeshPhysicalMaterial: The "iridescenceThicknessRange" property has been replaced by "iridescenceThicknessMinimum" and "iridescenceThicknessMaximum".`), [this.iridescenceThicknessMinimum, this.iridescenceThicknessMaximum];
		}
		set iridescenceThicknessRange(e) {
			jr(`MeshPhysicalMaterial: The "iridescenceThicknessRange" property has been replaced by "iridescenceThicknessMinimum" and "iridescenceThicknessMaximum".`), this.iridescenceThicknessMinimum = e[0], this.iridescenceThicknessMaximum = e[1];
		}
		copy(e) {
			return super.copy(e), this.defines = {
				STANDARD: ``,
				PHYSICAL: ``
			}, this.anisotropy = e.anisotropy, this.anisotropyRotation = e.anisotropyRotation, this.anisotropyMap = e.anisotropyMap, this.clearcoat = e.clearcoat, this.clearcoatMap = e.clearcoatMap, this.clearcoatRoughness = e.clearcoatRoughness, this.clearcoatRoughnessMap = e.clearcoatRoughnessMap, this.clearcoatNormalMap = e.clearcoatNormalMap, this.clearcoatNormalScale.copy(e.clearcoatNormalScale), this.diffuseRoughness = e.diffuseRoughness, this.diffuseRoughnessMap = e.diffuseRoughnessMap, this.dispersion = e.dispersion, this.ior = e.ior, this.iridescence = e.iridescence, this.iridescenceMap = e.iridescenceMap, this.iridescenceIOR = e.iridescenceIOR, this.iridescenceThicknessMinimum = e.iridescenceThicknessMinimum, this.iridescenceThicknessMaximum = e.iridescenceThicknessMaximum, this.iridescenceThicknessMap = e.iridescenceThicknessMap, this.retroreflectivity = e.retroreflectivity, this.sheen = e.sheen, this.sheenColor.copy(e.sheenColor), this.sheenColorMap = e.sheenColorMap, this.sheenRoughness = e.sheenRoughness, this.sheenRoughnessMap = e.sheenRoughnessMap, this.transmission = e.transmission, this.transmissionMap = e.transmissionMap, this.thickness = e.thickness, this.thicknessMap = e.thicknessMap, this.attenuationDistance = e.attenuationDistance, this.attenuationColor.copy(e.attenuationColor), this.specularIntensity = e.specularIntensity, this.specularIntensityMap = e.specularIntensityMap, this.specularColor.copy(e.specularColor), this.specularColorMap = e.specularColorMap, this;
		}
	};
	var Ju = class extends Y$3 {
		constructor(e) {
			super(), this.isMeshPhongMaterial = !0, this.type = `MeshPhongMaterial`, this.color = new U$3(16777215), this.specular = new U$3(1118481), this.shininess = 30, this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.emissive = new U$3(0), this.emissiveIntensity = 1, this.emissiveMap = null, this.bumpMap = null, this.bumpScale = 1, this.normalMap = null, this.normalMapType = 0, this.normalScale = new L$2(1, 1), this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.specularMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Hi(), this.combine = 0, this.reflectivity = 1, this.envMapIntensity = 1, this.refractionRatio = .98, this.wireframe = !1, this.wireframeLinewidth = 1, this.wireframeLinecap = `round`, this.wireframeLinejoin = `round`, this.flatShading = !1, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.color.copy(e.color), this.specular.copy(e.specular), this.shininess = e.shininess, this.map = e.map, this.lightMap = e.lightMap, this.lightMapIntensity = e.lightMapIntensity, this.aoMap = e.aoMap, this.aoMapIntensity = e.aoMapIntensity, this.emissive.copy(e.emissive), this.emissiveMap = e.emissiveMap, this.emissiveIntensity = e.emissiveIntensity, this.bumpMap = e.bumpMap, this.bumpScale = e.bumpScale, this.normalMap = e.normalMap, this.normalMapType = e.normalMapType, this.normalScale.copy(e.normalScale), this.displacementMap = e.displacementMap, this.displacementScale = e.displacementScale, this.displacementBias = e.displacementBias, this.specularMap = e.specularMap, this.alphaMap = e.alphaMap, this.envMap = e.envMap, this.envMapRotation.copy(e.envMapRotation), this.combine = e.combine, this.reflectivity = e.reflectivity, this.envMapIntensity = e.envMapIntensity, this.refractionRatio = e.refractionRatio, this.wireframe = e.wireframe, this.wireframeLinewidth = e.wireframeLinewidth, this.wireframeLinecap = e.wireframeLinecap, this.wireframeLinejoin = e.wireframeLinejoin, this.flatShading = e.flatShading, this.fog = e.fog, this;
		}
	};
	var Zu = class extends Y$3 {
		constructor(e) {
			super(), this.isMeshLambertMaterial = !0, this.type = `MeshLambertMaterial`, this.color = new U$3(16777215), this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.emissive = new U$3(0), this.emissiveIntensity = 1, this.emissiveMap = null, this.bumpMap = null, this.bumpScale = 1, this.normalMap = null, this.normalMapType = 0, this.normalScale = new L$2(1, 1), this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.specularMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Hi(), this.combine = 0, this.reflectivity = 1, this.envMapIntensity = 1, this.refractionRatio = .98, this.wireframe = !1, this.wireframeLinewidth = 1, this.wireframeLinecap = `round`, this.wireframeLinejoin = `round`, this.flatShading = !1, this.fog = !0, this.setValues(e);
		}
		copy(e) {
			return super.copy(e), this.color.copy(e.color), this.map = e.map, this.lightMap = e.lightMap, this.lightMapIntensity = e.lightMapIntensity, this.aoMap = e.aoMap, this.aoMapIntensity = e.aoMapIntensity, this.emissive.copy(e.emissive), this.emissiveMap = e.emissiveMap, this.emissiveIntensity = e.emissiveIntensity, this.bumpMap = e.bumpMap, this.bumpScale = e.bumpScale, this.normalMap = e.normalMap, this.normalMapType = e.normalMapType, this.normalScale.copy(e.normalScale), this.displacementMap = e.displacementMap, this.displacementScale = e.displacementScale, this.displacementBias = e.displacementBias, this.specularMap = e.specularMap, this.alphaMap = e.alphaMap, this.envMap = e.envMap, this.envMapRotation.copy(e.envMapRotation), this.combine = e.combine, this.reflectivity = e.reflectivity, this.envMapIntensity = e.envMapIntensity, this.refractionRatio = e.refractionRatio, this.wireframe = e.wireframe, this.wireframeLinewidth = e.wireframeLinewidth, this.wireframeLinecap = e.wireframeLinecap, this.wireframeLinejoin = e.wireframeLinejoin, this.flatShading = e.flatShading, this.fog = e.fog, this;
		}
	};
	function nd(e, t) {
		return !e || e.constructor === t ? e : typeof t.BYTES_PER_ELEMENT == `number` ? new t(e) : Array.prototype.slice.call(e);
	}
	function rd(e) {
		return e !== void 0 && e.inTangents !== void 0 && e.outTangents !== void 0;
	}
	function id(e) {
		function t(t, n) {
			return e[t] - e[n];
		}
		let n = e.length, r = Array(n);
		for (let e = 0; e !== n; ++e) r[e] = e;
		return r.sort(t), r;
	}
	function ad(e, t, n) {
		let r = e.length, i = new e.constructor(r);
		for (let a = 0, o = 0; o !== r; ++a) {
			let r = n[a] * t;
			for (let n = 0; n !== t; ++n) i[o++] = e[r + n];
		}
		return i;
	}
	function od(e, t, n, r) {
		let i = 1, a = e[0];
		for (; a !== void 0 && a[r] === void 0;) a = e[i++];
		if (a === void 0) return;
		let o = a[r];
		if (o !== void 0) {
			if (Array.isArray(o)) do
				o = a[r], o !== void 0 && (t.push(a.time), n.push(...o)), a = e[i++];
			while (a !== void 0);
			else if (o.toArray !== void 0) do
				o = a[r], o !== void 0 && (t.push(a.time), o.toArray(n, n.length)), a = e[i++];
			while (a !== void 0);
			else do
				o = a[r], o !== void 0 && (t.push(a.time), n.push(o)), a = e[i++];
			while (a !== void 0);
		}
	}
	var ud = class {
		constructor(e, t, n, r) {
			this.parameterPositions = e, this._cachedIndex = 0, this.resultBuffer = r === void 0 ? new t.constructor(n) : r, this.sampleValues = t, this.valueSize = n, this.settings = null, this.DefaultSettings_ = {};
		}
		evaluate(e) {
			let t = this.parameterPositions, n = this._cachedIndex, r = t[n], i = t[n - 1];
			validate_interval: {
				seek: {
					let a;
					linear_scan: {
						forward_scan: if (!(e < r)) {
							for (let a = n + 2;;) {
								if (r === void 0) {
									if (e < i) break forward_scan;
									return n = t.length, this._cachedIndex = n, this.copySampleValue_(n - 1);
								}
								if (n === a) break;
								if (i = r, r = t[++n], e < r) break seek;
							}
							a = t.length;
							break linear_scan;
						}
						if (!(e >= i)) {
							let o = t[1];
							e < o && (n = 2, i = o);
							for (let a = n - 2;;) {
								if (i === void 0) return this._cachedIndex = 0, this.copySampleValue_(0);
								if (n === a) break;
								if (r = i, i = t[--n - 1], e >= i) break seek;
							}
							a = n, n = 0;
							break linear_scan;
						}
						break validate_interval;
					}
					for (; n < a;) {
						let r = n + a >>> 1;
						e < t[r] ? a = r : n = r + 1;
					}
					if (r = t[n], i = t[n - 1], i === void 0) return this._cachedIndex = 0, this.copySampleValue_(0);
					if (r === void 0) return n = t.length, this._cachedIndex = n, this.copySampleValue_(n - 1);
				}
				this._cachedIndex = n, this.intervalChanged_(n, i, r);
			}
			return this.interpolate_(n, i, e, r);
		}
		getSettings_() {
			return this.settings || this.DefaultSettings_;
		}
		copySampleValue_(e) {
			let t = this.resultBuffer, n = this.sampleValues, r = this.valueSize, i = e * r;
			for (let e = 0; e !== r; ++e) t[e] = n[i + e];
			return t;
		}
		interpolate_() {
			throw Error(`THREE.Interpolant: Call to abstract method.`);
		}
		intervalChanged_() {}
	};
	var dd = class extends ud {
		constructor(e, t, n, r) {
			super(e, t, n, r), this._weightPrev = -0, this._offsetPrev = -0, this._weightNext = -0, this._offsetNext = -0, this.DefaultSettings_ = {
				endingStart: sn,
				endingEnd: sn
			};
		}
		intervalChanged_(e, t, n) {
			let r = this.parameterPositions, i = e - 2, a = e + 1, o = r[i], s = r[a];
			if (o === void 0) switch (this.getSettings_().endingStart) {
				case cn:
					i = e, o = 2 * t - n;
					break;
				case ln:
					i = r.length - 2, o = t + r[i] - r[i + 1];
					break;
				default: i = e, o = n;
			}
			if (s === void 0) switch (this.getSettings_().endingEnd) {
				case cn:
					a = e, s = 2 * n - t;
					break;
				case ln:
					a = 1, s = n + r[1] - r[0];
					break;
				default: a = e - 1, s = t;
			}
			let c = (n - t) * .5, l = this.valueSize;
			this._weightPrev = c / (t - o), this._weightNext = c / (s - n), this._offsetPrev = i * l, this._offsetNext = a * l;
		}
		interpolate_(e, t, n, r) {
			let i = this.resultBuffer, a = this.sampleValues, o = this.valueSize, s = e * o, c = s - o, l = this._offsetPrev, u = this._offsetNext, d = this._weightPrev, f = this._weightNext, p = (n - t) / (r - t), m = p * p, h = m * p, g = -d * h + 2 * d * m - d * p, _ = (1 + d) * h + (-1.5 - 2 * d) * m + (-.5 + d) * p + 1, v = (-1 - f) * h + (1.5 + f) * m + .5 * p, y = f * h - f * m;
			for (let e = 0; e !== o; ++e) i[e] = g * a[l + e] + _ * a[c + e] + v * a[s + e] + y * a[u + e];
			return i;
		}
	};
	var fd = class extends ud {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
		interpolate_(e, t, n, r) {
			let i = this.resultBuffer, a = this.sampleValues, o = this.valueSize, s = e * o, c = s - o, l = (n - t) / (r - t), u = 1 - l;
			for (let e = 0; e !== o; ++e) i[e] = a[c + e] * u + a[s + e] * l;
			return i;
		}
	};
	var pd = class extends ud {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
		interpolate_(e) {
			return this.copySampleValue_(e - 1);
		}
	};
	var md = class extends ud {
		interpolate_(e, t, n, r) {
			let i = this.resultBuffer, a = this.sampleValues, o = this.valueSize, s = e * o, c = s - o, l = this.inTangents, u = this.outTangents;
			if (!l || !u) {
				let e = (n - t) / (r - t), l = 1 - e;
				for (let t = 0; t !== o; ++t) i[t] = a[c + t] * l + a[s + t] * e;
				return i;
			}
			let d = o * 2, f = e - 1;
			for (let p = 0; p !== o; ++p) {
				let o = a[c + p], m = a[s + p], h = f * d + p * 2, g = u[h], _ = u[h + 1], v = e * d + p * 2, y = l[v], b = l[v + 1], x = _d(n, t, g, y, r);
				i[p] = hd(x, o, _, b, m);
			}
			return i;
		}
	};
	function hd(e, t, n, r, i) {
		let a = 1 - e;
		return a * a * a * t + 3 * a * a * e * n + 3 * a * e * e * r + e * e * e * i;
	}
	function gd(e, t, n, r, i) {
		let a = 1 - e;
		return 3 * a * a * (n - t) + 6 * a * e * (r - n) + 3 * e * e * (i - r);
	}
	function _d(e, t, n, r, i) {
		let a = (e - t) / (i - t);
		for (let o = 0; o < 8; o++) {
			let o = hd(a, t, n, r, i) - e;
			if (Math.abs(o) < 1e-10) break;
			let s = gd(a, t, n, r, i);
			if (Math.abs(s) < 1e-10) break;
			a = Math.max(0, Math.min(1, a - o / s));
		}
		return a;
	}
	var vd = class {
		constructor(e, t, n, r) {
			if (e === void 0) throw Error(`THREE.KeyframeTrack: track name is undefined`);
			if (t === void 0 || t.length === 0) throw Error(`THREE.KeyframeTrack: no keyframes in track named ` + e);
			this.name = e, this.times = nd(t, this.TimeBufferType), this.values = nd(n, this.ValueBufferType), this.setInterpolation(r || this.DefaultInterpolation);
		}
		static toJSON(e) {
			let t = e.constructor, n;
			if (t.toJSON !== this.toJSON) n = t.toJSON(e);
			else {
				n = {
					name: e.name,
					times: nd(e.times, Array),
					values: nd(e.values, Array)
				};
				let t = e.getInterpolation();
				t !== e.DefaultInterpolation && (n.interpolation = t), rd(e.settings) && (n.settings = {
					inTangents: nd(e.settings.inTangents, Array),
					outTangents: nd(e.settings.outTangents, Array)
				});
			}
			return n.type = e.ValueTypeName, n;
		}
		InterpolantFactoryMethodDiscrete(e) {
			return new pd(this.times, this.values, this.getValueSize(), e);
		}
		InterpolantFactoryMethodLinear(e) {
			return new fd(this.times, this.values, this.getValueSize(), e);
		}
		InterpolantFactoryMethodSmooth(e) {
			return new dd(this.times, this.values, this.getValueSize(), e);
		}
		InterpolantFactoryMethodBezier(e) {
			let t = new md(this.times, this.values, this.getValueSize(), e);
			return this.settings && (t.inTangents = this.settings.inTangents, t.outTangents = this.settings.outTangents), t;
		}
		setInterpolation(e) {
			let t;
			switch (e) {
				case nn:
					t = this.InterpolantFactoryMethodDiscrete;
					break;
				case rn:
					t = this.InterpolantFactoryMethodLinear;
					break;
				case an:
					t = this.InterpolantFactoryMethodSmooth;
					break;
				case on: t = this.InterpolantFactoryMethodBezier;
			}
			if (t === void 0) {
				let t = `unsupported interpolation for ` + this.ValueTypeName + ` keyframe track named ` + this.name;
				if (this.createInterpolant === void 0) {
					if (e !== this.DefaultInterpolation) this.setInterpolation(this.DefaultInterpolation);
					else throw Error(t);
				}
				return N$2(`KeyframeTrack:`, t), this;
			}
			return this.createInterpolant = t, this;
		}
		getInterpolation() {
			switch (this.createInterpolant) {
				case this.InterpolantFactoryMethodDiscrete: return nn;
				case this.InterpolantFactoryMethodLinear: return rn;
				case this.InterpolantFactoryMethodSmooth: return an;
				case this.InterpolantFactoryMethodBezier: return on;
			}
		}
		getValueSize() {
			return this.values.length / this.times.length;
		}
		shift(e) {
			if (e !== 0) {
				let t = this.times;
				for (let n = 0, r = t.length; n !== r; ++n) t[n] += e;
				rd(this.settings) && (yd(this.settings.inTangents, e), yd(this.settings.outTangents, e));
			}
			return this;
		}
		scale(e) {
			if (e !== 1) {
				let t = this.times;
				for (let n = 0, r = t.length; n !== r; ++n) t[n] *= e;
				rd(this.settings) && (bd(this.settings.inTangents, e), bd(this.settings.outTangents, e));
			}
			return this;
		}
		trim(e, t) {
			let n = this.times, r = n.length, i = 0, a = r - 1;
			for (; i !== r && n[i] < e;) ++i;
			for (; a !== -1 && n[a] > t;) --a;
			if (++a, i !== 0 || a !== r) {
				i >= a && (a = Math.max(a, 1), i = a - 1);
				let e = this.getValueSize();
				this.times = n.slice(i, a), this.values = this.values.slice(i * e, a * e);
			}
			return this;
		}
		validate() {
			let e = !0, t = this.getValueSize();
			t - Math.floor(t) !== 0 && (P$2(`KeyframeTrack: Invalid value size in track.`, this), e = !1);
			let n = this.times, r = this.values, i = n.length;
			i === 0 && (P$2(`KeyframeTrack: Track is empty.`, this), e = !1);
			let a = null;
			for (let t = 0; t !== i; t++) {
				let r = n[t];
				if (typeof r == `number` && isNaN(r)) {
					P$2(`KeyframeTrack: Time is not a valid number.`, this, t, r), e = !1;
					break;
				}
				if (a !== null && a > r) {
					P$2(`KeyframeTrack: Out of order keys.`, this, t, r, a), e = !1;
					break;
				}
				a = r;
			}
			if (r !== void 0 && Sr(r)) for (let t = 0, n = r.length; t !== n; ++t) {
				let n = r[t];
				if (isNaN(n)) {
					P$2(`KeyframeTrack: Value is not a valid number.`, this, t, n), e = !1;
					break;
				}
			}
			return e;
		}
		optimize() {
			let e = this.times.slice(), t = this.values.slice(), n = this.getValueSize(), r = this.getInterpolation() === an, i = e.length - 1, a = 1;
			for (let o = 1; o < i; ++o) {
				let i = !1, s = e[o];
				if (s !== e[o + 1] && (o !== 1 || s !== e[0])) {
					if (r) i = !0;
					else {
						let e = o * n, r = e - n, a = e + n;
						for (let o = 0; o !== n; ++o) {
							let n = t[e + o];
							if (n !== t[r + o] || n !== t[a + o]) {
								i = !0;
								break;
							}
						}
					}
				}
				if (i) {
					if (o !== a) {
						e[a] = e[o];
						let r = o * n, i = a * n;
						for (let e = 0; e !== n; ++e) t[i + e] = t[r + e];
					}
					++a;
				}
			}
			if (i > 0) {
				e[a] = e[i];
				for (let e = i * n, r = a * n, o = 0; o !== n; ++o) t[r + o] = t[e + o];
				++a;
			}
			return a === e.length ? (this.times = e, this.values = t) : (this.times = e.slice(0, a), this.values = t.slice(0, a * n)), this;
		}
		clone() {
			let e = this.times.slice(), t = this.values.slice(), n = this.constructor, r = new n(this.name, e, t);
			return r.createInterpolant = this.createInterpolant, rd(this.settings) && (r.settings = {
				inTangents: this.settings.inTangents.slice(),
				outTangents: this.settings.outTangents.slice()
			}), r;
		}
	};
	function yd(e, t) {
		for (let n = 0, r = e.length; n !== r; n += 2) e[n] += t;
	}
	function bd(e, t) {
		for (let n = 0, r = e.length; n !== r; n += 2) e[n] *= t;
	}
	vd.prototype.ValueTypeName = ``, vd.prototype.TimeBufferType = Float32Array, vd.prototype.ValueBufferType = Float32Array, vd.prototype.DefaultInterpolation = rn;
	var xd = class extends vd {
		constructor(e, t, n) {
			super(e, t, n);
		}
	};
	xd.prototype.ValueTypeName = `bool`, xd.prototype.ValueBufferType = Array, xd.prototype.DefaultInterpolation = nn, xd.prototype.InterpolantFactoryMethodLinear = void 0, xd.prototype.InterpolantFactoryMethodSmooth = void 0;
	var Sd = class extends vd {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
	};
	Sd.prototype.ValueTypeName = `color`;
	var Cd = class extends vd {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
	};
	Cd.prototype.ValueTypeName = `number`;
	var wd = class extends ud {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
		interpolate_(e, t, n, r) {
			let i = this.resultBuffer, a = this.sampleValues, o = this.valueSize, s = (n - t) / (r - t), c = e * o;
			for (let e = c + o; c !== e; c += 4) ci.slerpFlat(i, 0, a, c - o, a, c, s);
			return i;
		}
	};
	var Td = class extends vd {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
		InterpolantFactoryMethodLinear(e) {
			return new wd(this.times, this.values, this.getValueSize(), e);
		}
	};
	Td.prototype.ValueTypeName = `quaternion`, Td.prototype.InterpolantFactoryMethodSmooth = void 0;
	var Ed = class extends vd {
		constructor(e, t, n) {
			super(e, t, n);
		}
	};
	Ed.prototype.ValueTypeName = `string`, Ed.prototype.ValueBufferType = Array, Ed.prototype.DefaultInterpolation = nn, Ed.prototype.InterpolantFactoryMethodLinear = void 0, Ed.prototype.InterpolantFactoryMethodSmooth = void 0;
	var Dd = class extends vd {
		constructor(e, t, n, r) {
			super(e, t, n, r);
		}
	};
	Dd.prototype.ValueTypeName = `vector`;
	var Od = class {
		constructor(e = ``, t = -1, n = [], r = un) {
			this.name = e, this.tracks = n, this.duration = t, this.blendMode = r, this.uuid = zr(), this.userData = {}, this.duration < 0 && this.resetDuration();
		}
		static parse(e) {
			let t = [], n = e.tracks, r = 1 / (e.fps || 1);
			for (let e = 0, i = n.length; e !== i; ++e) t.push(Ad(n[e]).scale(r));
			let i = new this(e.name, e.duration, t, e.blendMode);
			return i.uuid = e.uuid, i.userData = JSON.parse(e.userData || `{}`), i;
		}
		static toJSON(e) {
			let t = [], n = e.tracks, r = {
				name: e.name,
				duration: e.duration,
				tracks: t,
				uuid: e.uuid,
				blendMode: e.blendMode,
				userData: JSON.stringify(e.userData)
			};
			for (let e = 0, r = n.length; e !== r; ++e) t.push(vd.toJSON(n[e]));
			return r;
		}
		static CreateFromMorphTargetSequence(e, t, n, r) {
			let i = t.length, a = [];
			for (let e = 0; e < i; e++) {
				let o = [], s = [];
				o.push((e + i - 1) % i, e, (e + 1) % i), s.push(0, 1, 0);
				let c = id(o);
				o = ad(o, 1, c), s = ad(s, 1, c), !r && o[0] === 0 && (o.push(i), s.push(s[0])), a.push(new Cd(`.morphTargetInfluences[` + t[e].name + `]`, o, s).scale(1 / n));
			}
			return new this(e, -1, a);
		}
		static findByName(e, t) {
			let n = e;
			if (!Array.isArray(e)) {
				let t = e;
				n = t.geometry && t.geometry.animations || t.animations;
			}
			for (let e = 0; e < n.length; e++) if (n[e].name === t) return n[e];
			return null;
		}
		static CreateClipsFromMorphTargetSequences(e, t, n) {
			let r = {}, i = /^([\w-]*?)([\d]+)$/;
			for (let t = 0, n = e.length; t < n; t++) {
				let n = e[t], a = n.name.match(i);
				if (a && a.length > 1) {
					let e = a[1], t = r[e];
					t || (r[e] = t = []), t.push(n);
				}
			}
			let a = [];
			for (let e in r) a.push(this.CreateFromMorphTargetSequence(e, r[e], t, n));
			return a;
		}
		resetDuration() {
			let e = this.tracks, t = 0;
			for (let n = 0, r = e.length; n !== r; ++n) {
				let e = this.tracks[n];
				t = Math.max(t, e.times[e.times.length - 1]);
			}
			return this.duration = t, this;
		}
		trim() {
			for (let e = 0; e < this.tracks.length; e++) this.tracks[e].trim(0, this.duration);
			return this;
		}
		validate() {
			let e = !0;
			for (let t = 0; t < this.tracks.length; t++) e &&= this.tracks[t].validate();
			return e;
		}
		optimize() {
			for (let e = 0; e < this.tracks.length; e++) this.tracks[e].optimize();
			return this;
		}
		clone() {
			let e = [];
			for (let t = 0; t < this.tracks.length; t++) e.push(this.tracks[t].clone());
			let t = new this.constructor(this.name, this.duration, e, this.blendMode);
			return t.userData = JSON.parse(JSON.stringify(this.userData)), t;
		}
		toJSON() {
			return this.constructor.toJSON(this);
		}
	};
	function kd(e) {
		switch (e.toLowerCase()) {
			case `scalar`:
			case `double`:
			case `float`:
			case `number`:
			case `integer`: return Cd;
			case `vector`:
			case `vector2`:
			case `vector3`:
			case `vector4`: return Dd;
			case `color`: return Sd;
			case `quaternion`: return Td;
			case `bool`:
			case `boolean`: return xd;
			case `string`: return Ed;
		}
		throw Error(`THREE.KeyframeTrack: Unsupported typeName: ` + e);
	}
	function Ad(e) {
		if (e.type === void 0) throw Error(`THREE.KeyframeTrack: track type undefined, can not parse`);
		let t = kd(e.type);
		if (e.times === void 0) {
			let t = [], n = [];
			od(e.keys, t, n, `value`), e.times = t, e.values = n;
		}
		let n;
		return n = t.parse === void 0 ? new t(e.name, e.times, e.values, e.interpolation) : t.parse(e), rd(e.settings) && (n.settings = {
			inTangents: nd(e.settings.inTangents, Float32Array),
			outTangents: nd(e.settings.outTangents, Float32Array)
		}), n;
	}
	var jd = {
		enabled: !1,
		files: {},
		add: function(e, t) {
			this.enabled !== !1 && (Md(e) || (this.files[e] = t));
		},
		get: function(e) {
			if (this.enabled !== !1 && !Md(e)) return this.files[e];
		},
		remove: function(e) {
			delete this.files[e];
		},
		clear: function() {
			this.files = {};
		}
	};
	function Md(e) {
		try {
			let t = e.slice(e.indexOf(`:`) + 1);
			return new URL(t).protocol === `blob:`;
		} catch {
			return !1;
		}
	}
	var Nd = class {
		constructor(e, t, n) {
			let r = this, i = !1, a = 0, o = 0, s, c = [];
			this.onStart = void 0, this.onLoad = e, this.onProgress = t, this.onError = n, this._abortController = null, this.itemStart = function(e) {
				o++, i === !1 && r.onStart !== void 0 && r.onStart(e, a, o), i = !0;
			}, this.itemEnd = function(e) {
				a++, r.onProgress !== void 0 && r.onProgress(e, a, o), a === o && (i = !1, r.onLoad !== void 0 && r.onLoad());
			}, this.itemError = function(e) {
				r.onError !== void 0 && r.onError(e);
			}, this.resolveURL = function(e) {
				return e = e.normalize(`NFC`), s ? s(e) : e;
			}, this.setURLModifier = function(e) {
				return s = e, this;
			}, this.addHandler = function(e, t) {
				return c.push(e, t), this;
			}, this.removeHandler = function(e) {
				let t = c.indexOf(e);
				return t !== -1 && c.splice(t, 2), this;
			}, this.getHandler = function(e) {
				for (let t = 0, n = c.length; t < n; t += 2) {
					let n = c[t], r = c[t + 1];
					if (n.global && (n.lastIndex = 0), n.test(e)) return r;
				}
				return null;
			}, this.abort = function() {
				return this.abortController.abort(), this._abortController = null, this;
			};
		}
		get abortController() {
			return this._abortController ||= new AbortController(), this._abortController;
		}
	};
	var Pd = new Nd();
	var Fd = class {
		constructor(e) {
			this.manager = e === void 0 ? Pd : e, this.crossOrigin = `anonymous`, this.withCredentials = !1, this.path = ``, this.resourcePath = ``, this.requestHeader = {}, this.priority = `auto`, this.cache = `default`, typeof __THREE_DEVTOOLS__ < `u` && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent(`observe`, { detail: this }));
		}
		load() {}
		loadAsync(e, t) {
			let n = this;
			return new Promise(function(r, i) {
				n.load(e, r, t, i);
			});
		}
		parse() {}
		setCrossOrigin(e) {
			return this.crossOrigin = e, this;
		}
		setWithCredentials(e) {
			return this.withCredentials = e, this;
		}
		setPath(e) {
			return this.path = e, this;
		}
		setResourcePath(e) {
			return this.resourcePath = e, this;
		}
		setRequestHeader(e) {
			return this.requestHeader = e, this;
		}
		setPriority(e) {
			return this.priority = e, this;
		}
		setCache(e) {
			return this.cache = e, this;
		}
		abort() {
			return this;
		}
	};
	Fd.DEFAULT_MATERIAL_NAME = `__DEFAULT`;
	var Id = {};
	var Ld = class extends Error {
		constructor(e, t) {
			super(e), this.response = t;
		}
	};
	var Rd = class extends Fd {
		constructor(e) {
			super(e), this.mimeType = ``, this.responseType = ``, this._abortController = new AbortController();
		}
		load(e, t, n, r) {
			e === void 0 && (e = ``), this.path !== void 0 && (e = this.path + e), e = this.manager.resolveURL(e);
			let i = jd.get(`file:${e}`);
			if (i !== void 0) {
				this.manager.itemStart(e), setTimeout(() => {
					t && t(i), this.manager.itemEnd(e);
				}, 0);
				return;
			}
			if (Id[e] !== void 0) {
				Id[e].push({
					onLoad: t,
					onProgress: n,
					onError: r
				});
				return;
			}
			Id[e] = [], Id[e].push({
				onLoad: t,
				onProgress: n,
				onError: r
			});
			let a = new Request(e, {
				headers: new Headers(this.requestHeader),
				credentials: this.withCredentials ? `include` : `same-origin`,
				priority: this.priority,
				cache: this.cache,
				signal: typeof AbortSignal.any == `function` ? AbortSignal.any([this._abortController.signal, this.manager.abortController.signal]) : this._abortController.signal
			}), o = this.mimeType, s = this.responseType;
			fetch(a).then((t) => {
				if (t.status === 200 || t.status === 0) {
					if (t.status === 0 && N$2(`FileLoader: HTTP Status 0 received.`), typeof ReadableStream > `u` || t.body === void 0 || t.body.getReader === void 0) return t;
					let n = Id[e], r = t.body.getReader(), i = t.headers.get(`X-File-Size`) || t.headers.get(`Content-Length`), a = i ? parseInt(i) : 0, o = a !== 0, s = 0, c = new ReadableStream({ start(e) {
						t();
						function t() {
							r.read().then(({ done: r, value: i }) => {
								if (r) e.close();
								else {
									s += i.byteLength;
									let r = new ProgressEvent(`progress`, {
										lengthComputable: o,
										loaded: s,
										total: a
									});
									for (let e = 0, t = n.length; e < t; e++) {
										let t = n[e];
										t.onProgress && t.onProgress(r);
									}
									e.enqueue(i), t();
								}
							}, (t) => {
								e.error(t);
							});
						}
					} });
					return new Response(c);
				}
				throw new Ld(`fetch for "${t.url}" responded with ${t.status}: ${t.statusText}`, t);
			}).then((e) => {
				switch (s) {
					case `arraybuffer`: return e.arrayBuffer();
					case `blob`: return e.blob();
					case `document`: return e.text().then((e) => new DOMParser().parseFromString(e, o));
					case `json`: return e.json();
					default:
						if (o === ``) return e.text();
						{
							let t = /charset="?([^;"\s]*)"?/i.exec(o), n = t && t[1] ? t[1].toLowerCase() : void 0, r = new TextDecoder(n);
							return e.arrayBuffer().then((e) => r.decode(e));
						}
				}
			}).then((t) => {
				jd.add(`file:${e}`, t);
				let n = Id[e];
				delete Id[e];
				for (let e = 0, r = n.length; e < r; e++) {
					let r = n[e];
					r.onLoad && r.onLoad(t);
				}
			}).catch((t) => {
				let n = Id[e];
				if (n === void 0) throw this.manager.itemError(e), t;
				delete Id[e];
				for (let e = 0, r = n.length; e < r; e++) {
					let r = n[e];
					r.onError && r.onError(t);
				}
				this.manager.itemError(e);
			}).finally(() => {
				this.manager.itemEnd(e);
			}), this.manager.itemStart(e);
		}
		setResponseType(e) {
			return this.responseType = e, this;
		}
		setMimeType(e) {
			return this.mimeType = e, this;
		}
		abort() {
			return this._abortController.abort(), this._abortController = new AbortController(), this;
		}
	};
	var Vd = /* @__PURE__ */ new WeakMap();
	var Hd = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(e, t, n, r) {
			this.path !== void 0 && (e = this.path + e), e = this.manager.resolveURL(e);
			let i = this, a = jd.get(`image:${e}`);
			if (a !== void 0) {
				if (a.complete === !0) i.manager.itemStart(e), setTimeout(function() {
					t && t(a), i.manager.itemEnd(e);
				}, 0);
				else {
					let e = Vd.get(a);
					e === void 0 && (e = [], Vd.set(a, e)), e.push({
						onLoad: t,
						onError: r
					});
				}
				return a;
			}
			let o = Cr(`img`);
			function s() {
				l(), t && t(this);
				let n = Vd.get(this) || [];
				for (let e = 0; e < n.length; e++) {
					let t = n[e];
					t.onLoad && t.onLoad(this);
				}
				Vd.delete(this), i.manager.itemEnd(e);
			}
			function c(t) {
				l(), r && r(t), jd.remove(`image:${e}`);
				let n = Vd.get(this) || [];
				for (let e = 0; e < n.length; e++) {
					let r = n[e];
					r.onError && r.onError(t);
				}
				Vd.delete(this), i.manager.itemError(e), i.manager.itemEnd(e);
			}
			function l() {
				o.removeEventListener(`load`, s, !1), o.removeEventListener(`error`, c, !1);
			}
			return o.addEventListener(`load`, s, !1), o.addEventListener(`error`, c, !1), e.slice(0, 5) !== `data:` && this.crossOrigin !== void 0 && (o.crossOrigin = this.crossOrigin), jd.add(`image:${e}`, o), i.manager.itemStart(e), o.fetchPriority = this.priority, o.src = e, o;
		}
	};
	var Wd = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(e, t, n, r) {
			let i = this, a = new Os(), o = new Rd(this.manager);
			return o.setPriority(this.priority), o.setCache(this.cache), o.setResponseType(`arraybuffer`), o.setRequestHeader(this.requestHeader), o.setPath(this.path), o.setWithCredentials(i.withCredentials), o.load(e, function(e) {
				let n;
				try {
					n = i.parse(e);
				} catch (e) {
					r === void 0 ? P$2(e) : r(e);
					return;
				}
				i._applyTexData(a, n), t && t(a, n);
			}, n, r), a;
		}
		createDataTexture(e) {
			let t = new Os();
			return this._applyTexData(t, this.parse(e)), t;
		}
		_applyTexData(e, t) {
			t.image === void 0 ? t.data !== void 0 && (e.image.width = t.width, e.image.height = t.height, e.image.data = t.data) : e.image = t.image, e.wrapS = t.wrapS === void 0 ? Fe$1 : t.wrapS, e.wrapT = t.wrapT === void 0 ? Fe$1 : t.wrapT, e.magFilter = t.magFilter === void 0 ? He$1 : t.magFilter, e.minFilter = t.minFilter === void 0 ? He$1 : t.minFilter, e.anisotropy = t.anisotropy === void 0 ? 1 : t.anisotropy, t.colorSpace !== void 0 && (e.colorSpace = t.colorSpace), t.flipY !== void 0 && (e.flipY = t.flipY), t.format !== void 0 && (e.format = t.format), t.type !== void 0 && (e.type = t.type), t.mipmaps !== void 0 && (e.mipmaps = t.mipmaps, e.minFilter = 1008), t.mipmapCount === 1 && (e.minFilter = 1006), t.generateMipmaps !== void 0 && (e.generateMipmaps = t.generateMipmaps), e.needsUpdate = !0;
		}
	};
	var Gd = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(e, t, n, r) {
			let i = new z$4(), a = new Hd(this.manager);
			return a.setPriority(this.priority), a.setCache(this.cache), a.setCrossOrigin(this.crossOrigin), a.setPath(this.path), a.load(e, function(e) {
				i.image = e, i.needsUpdate = !0, t !== void 0 && t(i);
			}, n, r), i;
		}
	};
	var Kd = class extends H$4 {
		static registerNode(e) {
			this.prototype._lightNode = e;
		}
		constructor(e, t = 1) {
			super(), this.isLight = !0, this.type = `Light`, this.color = new U$3(e), this.intensity = t;
		}
		copy(e, t) {
			return super.copy(e, t), this.color.copy(e.color), this.intensity = e.intensity, this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.color = this.color.getHex(), t.object.intensity = this.intensity, t;
		}
	};
	var Jd = new V$5();
	var Yd = new R$3();
	var Xd = new R$3();
	var Zd = class {
		constructor(e) {
			this.camera = e, this.intensity = 1, this.bias = 0, this.biasNode = null, this.filterNode = null, this.shadowNode = null, this.normalBias = 0, this.radius = 1, this.blurSamples = 8, this.mapSize = new L$2(512, 512), this.mapType = qe$1, this.map = null, this.mapPass = null, this.matrix = new V$5(), this.autoUpdate = !0, this.needsUpdate = !1, this._frustum = new Ws(), this._frameExtents = new L$2(1, 1), this._viewportCount = 1, this._viewports = [new B$5(0, 0, 1, 1)];
		}
		getViewportCount() {
			return this._viewportCount;
		}
		getCamera() {
			return this.camera;
		}
		getFrustum() {
			return this._frustum;
		}
		updateMatrices(e) {
			let t = this.camera;
			Yd.setFromMatrixPosition(e.matrixWorld), t.position.copy(Yd), Xd.setFromMatrixPosition(e.target.matrixWorld), t.lookAt(Xd), t.updateMatrixWorld(), this._updateMatrix(t, this.matrix, this._frustum);
		}
		_updateMatrix(e, t, n, r) {
			Jd.multiplyMatrices(e.projectionMatrix, e.matrixWorldInverse), n.setFromProjectionMatrix(Jd, e.coordinateSystem, e.reversedDepth);
			let i = this._frameExtents, a = r ? r.z / i.x : 1, o = r ? r.w / i.y : 1, s = r ? r.x / i.x : 0, c = r ? r.y / i.y : 0;
			e.coordinateSystem === 2001 || e.reversedDepth ? t.set(.5 * a, 0, 0, .5 * a + s, 0, .5 * o, 0, .5 * o + c, 0, 0, 1, 0, 0, 0, 0, 1) : t.set(.5 * a, 0, 0, .5 * a + s, 0, .5 * o, 0, .5 * o + c, 0, 0, .5, .5, 0, 0, 0, 1), t.multiply(Jd);
		}
		getViewport(e) {
			return this._viewports[e];
		}
		getFrameExtents() {
			return this._frameExtents;
		}
		dispose() {
			this.map && this.map.dispose(), this.mapPass && this.mapPass.dispose();
		}
		copy(e) {
			return this.camera = e.camera.clone(), this.intensity = e.intensity, this.bias = e.bias, this.radius = e.radius, this.autoUpdate = e.autoUpdate, this.needsUpdate = e.needsUpdate, this.normalBias = e.normalBias, this.blurSamples = e.blurSamples, this.mapSize.copy(e.mapSize), this.mapType = e.mapType, this.biasNode = e.biasNode, this.filterNode = e.filterNode, this;
		}
		clone() {
			return new this.constructor().copy(this);
		}
		toJSON() {
			let e = {};
			return e.intensity = this.intensity, e.bias = this.bias, e.normalBias = this.normalBias, e.radius = this.radius, e.autoUpdate = this.autoUpdate, e.blurSamples = this.blurSamples, e.mapSize = this.mapSize.toArray(), e.mapType = this.mapType, e.camera = this.camera.toJSON(!1).object, delete e.camera.matrix, e;
		}
	};
	var Qd = new R$3();
	var $d = new ci();
	var ef = new R$3();
	var tf = class extends H$4 {
		constructor() {
			super(), this.isCamera = !0, this.type = `Camera`, this.matrixWorldInverse = new V$5(), this.projectionMatrix = new V$5(), this.projectionMatrixInverse = new V$5(), this.coordinateSystem = ur, this._reversedDepth = !1;
		}
		get reversedDepth() {
			return this._reversedDepth;
		}
		copy(e, t) {
			return super.copy(e, t), this.matrixWorldInverse.copy(e.matrixWorldInverse), this.projectionMatrix.copy(e.projectionMatrix), this.projectionMatrixInverse.copy(e.projectionMatrixInverse), this.coordinateSystem = e.coordinateSystem, this;
		}
		getWorldDirection(e) {
			return super.getWorldDirection(e).negate();
		}
		updateMatrixWorld(e) {
			super.updateMatrixWorld(e), this.matrixWorld.decompose(Qd, $d, ef), ef.x === 1 && ef.y === 1 && ef.z === 1 ? this.matrixWorldInverse.copy(this.matrixWorld).invert() : this.matrixWorldInverse.compose(Qd, $d, ef.set(1, 1, 1)).invert();
		}
		updateWorldMatrix(e, t, n = !1) {
			let r = super.updateWorldMatrix(e, t, n);
			return this.matrixWorld.decompose(Qd, $d, ef), ef.x === 1 && ef.y === 1 && ef.z === 1 ? this.matrixWorldInverse.copy(this.matrixWorld).invert() : this.matrixWorldInverse.compose(Qd, $d, ef.set(1, 1, 1)).invert(), r;
		}
		clone() {
			return new this.constructor().copy(this);
		}
	};
	var nf = new R$3();
	var rf = new L$2();
	var af = new L$2();
	var of = class extends tf {
		constructor(e = 50, t = 1, n = .1, r = 2e3) {
			super(), this.isPerspectiveCamera = !0, this.type = `PerspectiveCamera`, this.fov = e, this.zoom = 1, this.near = n, this.far = r, this.focus = 10, this.aspect = t, this.view = null, this.filmGauge = 35, this.filmOffset = 0, this.updateProjectionMatrix();
		}
		copy(e, t) {
			return super.copy(e, t), this.fov = e.fov, this.zoom = e.zoom, this.near = e.near, this.far = e.far, this.focus = e.focus, this.aspect = e.aspect, this.view = e.view === null ? null : Object.assign({}, e.view), this.filmGauge = e.filmGauge, this.filmOffset = e.filmOffset, this;
		}
		setFocalLength(e) {
			let t = .5 * this.getFilmHeight() / e;
			this.fov = Rr * 2 * Math.atan(t), this.updateProjectionMatrix();
		}
		getFocalLength() {
			let e = Math.tan(Lr * .5 * this.fov);
			return .5 * this.getFilmHeight() / e;
		}
		getEffectiveFOV() {
			return Rr * 2 * Math.atan(Math.tan(Lr * .5 * this.fov) / this.zoom);
		}
		getFilmWidth() {
			return this.filmGauge * Math.min(this.aspect, 1);
		}
		getFilmHeight() {
			return this.filmGauge / Math.max(this.aspect, 1);
		}
		getViewBounds(e, t, n) {
			nf.set(-1, -1, .5).applyMatrix4(this.projectionMatrixInverse), t.set(nf.x, nf.y).multiplyScalar(-e / nf.z), nf.set(1, 1, .5).applyMatrix4(this.projectionMatrixInverse), n.set(nf.x, nf.y).multiplyScalar(-e / nf.z);
		}
		getViewSize(e, t) {
			return this.getViewBounds(e, rf, af), t.subVectors(af, rf);
		}
		setViewOffset(e, t, n, r, i, a) {
			this.aspect = e / t, this.view === null && (this.view = {
				enabled: !0,
				fullWidth: 1,
				fullHeight: 1,
				offsetX: 0,
				offsetY: 0,
				width: 1,
				height: 1
			}), this.view.enabled = !0, this.view.fullWidth = e, this.view.fullHeight = t, this.view.offsetX = n, this.view.offsetY = r, this.view.width = i, this.view.height = a, this.updateProjectionMatrix();
		}
		clearViewOffset() {
			this.view !== null && (this.view.enabled = !1), this.updateProjectionMatrix();
		}
		updateProjectionMatrix() {
			let e = this.near, t = e * Math.tan(Lr * .5 * this.fov) / this.zoom, n = 2 * t, r = this.aspect * n, i = -.5 * r, a = this.view;
			if (this.view !== null && this.view.enabled) {
				let e = a.fullWidth, o = a.fullHeight;
				i += a.offsetX * r / e, t -= a.offsetY * n / o, r *= a.width / e, n *= a.height / o;
			}
			let o = this.filmOffset;
			o !== 0 && (i += e * o / this.getFilmWidth()), this.projectionMatrix.makePerspective(i, i + r, t, t - n, e, this.far, this.coordinateSystem, this.reversedDepth), this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.fov = this.fov, t.object.zoom = this.zoom, t.object.near = this.near, t.object.far = this.far, t.object.focus = this.focus, t.object.aspect = this.aspect, this.view !== null && (t.object.view = Object.assign({}, this.view)), t.object.filmGauge = this.filmGauge, t.object.filmOffset = this.filmOffset, t;
		}
	};
	var sf = class extends Zd {
		constructor() {
			super(new of(50, 1, .5, 500)), this.isSpotLightShadow = !0, this.focus = 1, this.aspect = 1;
		}
		updateMatrices(e) {
			let t = this.camera, n = Rr * 2 * e.angle * this.focus, r = this.mapSize.width / this.mapSize.height * this.aspect, i = e.distance || t.far;
			(n !== t.fov || r !== t.aspect || i !== t.far) && (t.fov = n, t.aspect = r, t.far = i, t.updateProjectionMatrix()), super.updateMatrices(e);
		}
		copy(e) {
			return super.copy(e), this.focus = e.focus, this.aspect = e.aspect, this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.focus = this.focus, e.aspect = this.aspect, e;
		}
	};
	var cf = class extends Kd {
		constructor(e, t, n = 0, r = Math.PI / 3, i = 0, a = 2) {
			super(e, t), this.isSpotLight = !0, this.type = `SpotLight`, this.position.copy(H$4.DEFAULT_UP), this.updateMatrix(), this.target = new H$4(), this.distance = n, this.angle = r, this.penumbra = i, this.decay = a, this.map = null, this.shadow = new sf();
		}
		get power() {
			return this.intensity * Math.PI;
		}
		set power(e) {
			this.intensity = e / Math.PI;
		}
		dispose() {
			super.dispose(), this.shadow.dispose();
		}
		copy(e, t) {
			return super.copy(e, t), this.distance = e.distance, this.angle = e.angle, this.penumbra = e.penumbra, this.decay = e.decay, this.target = e.target.clone(), this.map = e.map, this.shadow = e.shadow.clone(), this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.distance = this.distance, t.object.angle = this.angle, t.object.decay = this.decay, t.object.penumbra = this.penumbra, t.object.target = this.target.uuid, this.map && this.map.isTexture && (t.object.map = this.map.toJSON(e).uuid), t.object.shadow = this.shadow.toJSON(), t;
		}
	};
	var lf = class extends Zd {
		constructor() {
			super(new of(90, 1, .5, 500)), this.isPointLightShadow = !0;
		}
	};
	var uf = class extends Kd {
		constructor(e, t, n = 0, r = 2) {
			super(e, t), this.isPointLight = !0, this.type = `PointLight`, this.distance = n, this.decay = r, this.shadow = new lf();
		}
		get power() {
			return this.intensity * 4 * Math.PI;
		}
		set power(e) {
			this.intensity = e / (4 * Math.PI);
		}
		dispose() {
			super.dispose(), this.shadow.dispose();
		}
		copy(e, t) {
			return super.copy(e, t), this.distance = e.distance, this.decay = e.decay, this.shadow = e.shadow.clone(), this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.distance = this.distance, t.object.decay = this.decay, t.object.shadow = this.shadow.toJSON(), t;
		}
	};
	var df = class extends tf {
		constructor(e = -1, t = 1, n = 1, r = -1, i = .1, a = 2e3) {
			super(), this.isOrthographicCamera = !0, this.type = `OrthographicCamera`, this.zoom = 1, this.view = null, this.left = e, this.right = t, this.top = n, this.bottom = r, this.near = i, this.far = a, this.updateProjectionMatrix();
		}
		copy(e, t) {
			return super.copy(e, t), this.left = e.left, this.right = e.right, this.top = e.top, this.bottom = e.bottom, this.near = e.near, this.far = e.far, this.zoom = e.zoom, this.view = e.view === null ? null : Object.assign({}, e.view), this;
		}
		setViewOffset(e, t, n, r, i, a) {
			this.view === null && (this.view = {
				enabled: !0,
				fullWidth: 1,
				fullHeight: 1,
				offsetX: 0,
				offsetY: 0,
				width: 1,
				height: 1
			}), this.view.enabled = !0, this.view.fullWidth = e, this.view.fullHeight = t, this.view.offsetX = n, this.view.offsetY = r, this.view.width = i, this.view.height = a, this.updateProjectionMatrix();
		}
		clearViewOffset() {
			this.view !== null && (this.view.enabled = !1), this.updateProjectionMatrix();
		}
		updateProjectionMatrix() {
			let e = (this.right - this.left) / (2 * this.zoom), t = (this.top - this.bottom) / (2 * this.zoom), n = (this.right + this.left) / 2, r = (this.top + this.bottom) / 2, i = n - e, a = n + e, o = r + t, s = r - t;
			if (this.view !== null && this.view.enabled) {
				let e = (this.right - this.left) / this.view.fullWidth / this.zoom, t = (this.top - this.bottom) / this.view.fullHeight / this.zoom;
				i += e * this.view.offsetX, a = i + e * this.view.width, o -= t * this.view.offsetY, s = o - t * this.view.height;
			}
			this.projectionMatrix.makeOrthographic(i, a, o, s, this.near, this.far, this.coordinateSystem, this.reversedDepth), this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.zoom = this.zoom, t.object.left = this.left, t.object.right = this.right, t.object.top = this.top, t.object.bottom = this.bottom, t.object.near = this.near, t.object.far = this.far, this.view !== null && (t.object.view = Object.assign({}, this.view)), t;
		}
	};
	var ff = class extends Zd {
		constructor() {
			super(new df(-5, 5, 5, -5, .5, 500)), this.isDirectionalLightShadow = !0;
		}
	};
	var pf = class extends Kd {
		constructor(e, t) {
			super(e, t), this.isDirectionalLight = !0, this.type = `DirectionalLight`, this.position.copy(H$4.DEFAULT_UP), this.updateMatrix(), this.target = new H$4(), this.shadow = new ff();
		}
		dispose() {
			super.dispose(), this.shadow.dispose();
		}
		copy(e, t) {
			return super.copy(e, t), this.target = e.target.clone(), this.shadow = e.shadow.clone(), this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.shadow = this.shadow.toJSON(), t.object.target = this.target.uuid, t;
		}
	};
	var mf = class extends Kd {
		constructor(e, t) {
			super(e, t), this.isAmbientLight = !0, this.type = `AmbientLight`;
		}
	};
	var hf = class extends Kd {
		constructor(e, t, n = 10, r = 10) {
			super(e, t), this.isRectAreaLight = !0, this.type = `RectAreaLight`, this.width = n, this.height = r;
		}
		get power() {
			return this.intensity * this.width * this.height * Math.PI;
		}
		set power(e) {
			this.intensity = e / (this.width * this.height * Math.PI);
		}
		copy(e, t) {
			return super.copy(e, t), this.width = e.width, this.height = e.height, this;
		}
		toJSON(e) {
			let t = super.toJSON(e);
			return t.object.width = this.width, t.object.height = this.height, t;
		}
	};
	var bf = class {
		static extractUrlBase(e) {
			let t = e.lastIndexOf(`/`);
			return t === -1 ? `./` : e.slice(0, t + 1);
		}
		static resolveURL(e, t) {
			return typeof e != `string` || e === `` ? `` : (/^https?:\/\//i.test(t) && /^\//.test(e) && (t = t.replace(/(^https?:\/\/[^\/]+).*/i, `$1`)), /^(https?:)?\/\//i.test(e) || /^data:.*,.*$/i.test(e) || /^blob:.*$/i.test(e) ? e : t + e);
		}
	};
	new V$5();
	new V$5();
	new V$5();
	new R$3();
	new ci();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new ci();
	new R$3();
	new R$3();
	var np = RegExp(`[\\[\\]\\.:\\/]`, `g`);
	var rp = RegExp(`^((?:[^\\[\\]\\.:\\/]+[\\/:])*)([^\\[\\]:\\/]+)?(?:\\.([^\\[\\]\\.:\\/]+)(?:\\[(.+)\\])?)?\\.([^\\[\\]\\.:\\/]+)(?:\\[(.+)\\])?$`);
	var ip = [
		`material`,
		`materials`,
		`bones`,
		`map`
	];
	var ap = [
		`__proto__`,
		`constructor`,
		`prototype`
	];
	var op = class {
		constructor(e, t, n) {
			let r = n || Z$3.parseTrackName(t);
			this._targetGroup = e, this._bindings = e.subscribe_(t, r);
		}
		getValue(e, t) {
			this.bind();
			let n = this._targetGroup.nCachedObjects_, r = this._bindings[n];
			r !== void 0 && r.getValue(e, t);
		}
		setValue(e, t) {
			let n = this._bindings;
			for (let r = this._targetGroup.nCachedObjects_, i = n.length; r !== i; ++r) n[r].setValue(e, t);
		}
		bind() {
			let e = this._bindings;
			for (let t = this._targetGroup.nCachedObjects_, n = e.length; t !== n; ++t) e[t].bind();
		}
		unbind() {
			let e = this._bindings;
			for (let t = this._targetGroup.nCachedObjects_, n = e.length; t !== n; ++t) e[t].unbind();
		}
	};
	var Z$3 = class Z$3 {
		constructor(e, t, n) {
			this.path = t, this.parsedPath = n || Z$3.parseTrackName(t), this.node = Z$3.findNode(e, this.parsedPath.nodeName), this.rootNode = e, this.getValue = this._getValue_unbound, this.setValue = this._setValue_unbound;
		}
		static create(e, t, n) {
			return e && e.isAnimationObjectGroup ? new Z$3.Composite(e, t, n) : new Z$3(e, t, n);
		}
		static sanitizeNodeName(e) {
			return e.replace(/\s/g, `_`).replace(np, ``);
		}
		static parseTrackName(e) {
			let t = rp.exec(e);
			if (t === null) throw Error(`THREE.PropertyBinding: Cannot parse trackName: ` + e);
			let n = {
				nodeName: t[2],
				objectName: t[3],
				objectIndex: t[4],
				propertyName: t[5],
				propertyIndex: t[6]
			}, r = n.nodeName && n.nodeName.lastIndexOf(`.`);
			if (r !== void 0 && r !== -1) {
				let e = n.nodeName.substring(r + 1);
				ip.indexOf(e) !== -1 && (n.nodeName = n.nodeName.substring(0, r), n.objectName = e);
			}
			if (n.propertyName === null || n.propertyName.length === 0) throw Error(`THREE.PropertyBinding: can not parse propertyName from trackName: ` + e);
			return n;
		}
		static findNode(e, t) {
			if (t === void 0 || t === `` || t === `.` || t === -1 || t === e.name || t === e.uuid) return e;
			if (e.skeleton) {
				let n = e.skeleton.getBoneByName(t);
				if (n !== void 0) return n;
			}
			if (e.children) {
				let n = function(e) {
					for (let r = 0; r < e.length; r++) {
						let i = e[r];
						if (i.name === t || i.uuid === t) return i;
						let a = n(i.children);
						if (a) return a;
					}
					return null;
				}, r = n(e.children);
				if (r) return r;
			}
			return null;
		}
		_getValue_unavailable() {}
		_setValue_unavailable() {}
		_getValue_direct(e, t) {
			e[t] = this.targetObject[this.propertyName];
		}
		_getValue_array(e, t) {
			let n = this.resolvedProperty;
			for (let r = 0, i = n.length; r !== i; ++r) e[t++] = n[r];
		}
		_getValue_arrayElement(e, t) {
			e[t] = this.resolvedProperty[this.propertyIndex];
		}
		_getValue_toArray(e, t) {
			this.resolvedProperty.toArray(e, t);
		}
		_setValue_direct(e, t) {
			this.targetObject[this.propertyName] = e[t];
		}
		_setValue_direct_setNeedsUpdate(e, t) {
			this.targetObject[this.propertyName] = e[t], this.targetObject.needsUpdate = !0;
		}
		_setValue_direct_setMatrixWorldNeedsUpdate(e, t) {
			this.targetObject[this.propertyName] = e[t], this.targetObject.matrixWorldNeedsUpdate = !0;
		}
		_setValue_array(e, t) {
			let n = this.resolvedProperty;
			for (let r = 0, i = n.length; r !== i; ++r) n[r] = e[t++];
		}
		_setValue_array_setNeedsUpdate(e, t) {
			let n = this.resolvedProperty;
			for (let r = 0, i = n.length; r !== i; ++r) n[r] = e[t++];
			this.targetObject.needsUpdate = !0;
		}
		_setValue_array_setMatrixWorldNeedsUpdate(e, t) {
			let n = this.resolvedProperty;
			for (let r = 0, i = n.length; r !== i; ++r) n[r] = e[t++];
			this.targetObject.matrixWorldNeedsUpdate = !0;
		}
		_setValue_arrayElement(e, t) {
			this.resolvedProperty[this.propertyIndex] = e[t];
		}
		_setValue_arrayElement_setNeedsUpdate(e, t) {
			this.resolvedProperty[this.propertyIndex] = e[t], this.targetObject.needsUpdate = !0;
		}
		_setValue_arrayElement_setMatrixWorldNeedsUpdate(e, t) {
			this.resolvedProperty[this.propertyIndex] = e[t], this.targetObject.matrixWorldNeedsUpdate = !0;
		}
		_setValue_fromArray(e, t) {
			this.resolvedProperty.fromArray(e, t);
		}
		_setValue_fromArray_setNeedsUpdate(e, t) {
			this.resolvedProperty.fromArray(e, t), this.targetObject.needsUpdate = !0;
		}
		_setValue_fromArray_setMatrixWorldNeedsUpdate(e, t) {
			this.resolvedProperty.fromArray(e, t), this.targetObject.matrixWorldNeedsUpdate = !0;
		}
		_getValue_unbound(e, t) {
			this.bind(), this.getValue(e, t);
		}
		_setValue_unbound(e, t) {
			this.bind(), this.setValue(e, t);
		}
		bind() {
			let e = this.node, t = this.parsedPath, n = t.objectName, r = t.propertyName, i = t.propertyIndex;
			if (e || (e = Z$3.findNode(this.rootNode, t.nodeName), this.node = e), this.getValue = this._getValue_unavailable, this.setValue = this._setValue_unavailable, !e) {
				N$2(`PropertyBinding: No target node found for track: ` + this.path + `.`);
				return;
			}
			if (ap.includes(n) || ap.includes(t.objectIndex) || ap.includes(r) || ap.includes(i)) {
				P$2(`PropertyBinding: Can not bind to unsafe property for track: ` + this.path + `.`);
				return;
			}
			if (n) {
				let r = t.objectIndex;
				switch (n) {
					case `materials`:
						if (!e.material) {
							P$2(`PropertyBinding: Can not bind to material as node does not have a material.`, this);
							return;
						}
						if (!e.material.materials) {
							P$2(`PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.`, this);
							return;
						}
						e = e.material.materials;
						break;
					case `bones`:
						if (!e.skeleton) {
							P$2(`PropertyBinding: Can not bind to bones as node does not have a skeleton.`, this);
							return;
						}
						e = e.skeleton.bones;
						for (let t = 0; t < e.length; t++) if (e[t].name === r) {
							r = t;
							break;
						}
						break;
					case `map`:
						if (`map` in e) {
							e = e.map;
							break;
						}
						if (!e.material) {
							P$2(`PropertyBinding: Can not bind to material as node does not have a material.`, this);
							return;
						}
						if (!e.material.map) {
							P$2(`PropertyBinding: Can not bind to material.map as node.material does not have a map.`, this);
							return;
						}
						e = e.material.map;
						break;
					default:
						if (e[n] === void 0) {
							P$2(`PropertyBinding: Can not bind to objectName of node undefined.`, this);
							return;
						}
						e = e[n];
				}
				if (r !== void 0) {
					if (e[r] === void 0) {
						P$2(`PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.`, this, e);
						return;
					}
					e = e[r];
				}
			}
			let a = e[r];
			if (a === void 0) {
				let n = t.nodeName;
				P$2(`PropertyBinding: Trying to update property for track: ` + n + `.` + r + ` but it wasn't found.`, e);
				return;
			}
			let o = this.Versioning.None;
			this.targetObject = e, e.isMaterial === !0 ? o = this.Versioning.NeedsUpdate : e.isObject3D === !0 && (o = this.Versioning.MatrixWorldNeedsUpdate);
			let s = this.BindingType.Direct;
			if (i !== void 0) {
				if (r === `morphTargetInfluences`) {
					if (!e.geometry) {
						P$2(`PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.`, this);
						return;
					}
					if (!e.geometry.morphAttributes) {
						P$2(`PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.`, this);
						return;
					}
					e.morphTargetDictionary[i] !== void 0 && (i = e.morphTargetDictionary[i]);
				}
				if (a[i] === void 0) {
					P$2(`PropertyBinding: Trying to update property index for track: ` + this.path + ` but it wasn't found.`, e);
					return;
				}
				s = this.BindingType.ArrayElement, this.resolvedProperty = a, this.propertyIndex = i;
			} else a.fromArray !== void 0 && a.toArray !== void 0 ? (s = this.BindingType.HasFromToArray, this.resolvedProperty = a) : Array.isArray(a) ? (s = this.BindingType.EntireArray, this.resolvedProperty = a) : this.propertyName = r;
			this.getValue = this.GetterByBindingType[s], this.setValue = this.SetterByBindingTypeAndVersioning[s][o];
		}
		unbind() {
			this.node = null, this.getValue = this._getValue_unbound, this.setValue = this._setValue_unbound;
		}
	};
	Z$3.Composite = op, Z$3.prototype.BindingType = {
		Direct: 0,
		EntireArray: 1,
		ArrayElement: 2,
		HasFromToArray: 3
	}, Z$3.prototype.Versioning = {
		None: 0,
		NeedsUpdate: 1,
		MatrixWorldNeedsUpdate: 2
	}, Z$3.prototype.GetterByBindingType = [
		Z$3.prototype._getValue_direct,
		Z$3.prototype._getValue_array,
		Z$3.prototype._getValue_arrayElement,
		Z$3.prototype._getValue_toArray
	], Z$3.prototype.SetterByBindingTypeAndVersioning = [
		[
			Z$3.prototype._setValue_direct,
			Z$3.prototype._setValue_direct_setNeedsUpdate,
			Z$3.prototype._setValue_direct_setMatrixWorldNeedsUpdate
		],
		[
			Z$3.prototype._setValue_array,
			Z$3.prototype._setValue_array_setNeedsUpdate,
			Z$3.prototype._setValue_array_setMatrixWorldNeedsUpdate
		],
		[
			Z$3.prototype._setValue_arrayElement,
			Z$3.prototype._setValue_arrayElement_setNeedsUpdate,
			Z$3.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate
		],
		[
			Z$3.prototype._setValue_fromArray,
			Z$3.prototype._setValue_fromArray_setNeedsUpdate,
			Z$3.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate
		]
	];
	new V$5();
	var Cp = class {
		static {
			this.prototype.isMatrix2 = !0;
		}
		constructor(e, t, n, r) {
			this.elements = [
				1,
				0,
				0,
				1
			], e !== void 0 && this.set(e, t, n, r);
		}
		identity() {
			return this.set(1, 0, 0, 1), this;
		}
		fromArray(e, t = 0) {
			for (let n = 0; n < 4; n++) this.elements[n] = e[n + t];
			return this;
		}
		set(e, t, n, r) {
			let i = this.elements;
			return i[0] = e, i[2] = t, i[1] = n, i[3] = r, this;
		}
	};
	new L$2();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new V$5();
	new V$5();
	new R$3();
	new U$3();
	new U$3();
	new R$3();
	new R$3();
	new R$3();
	new R$3();
	new tf();
	new Ma();
	new R$3();
	var dm = fm();
	function fm() {
		let e = /* @__PURE__ */ new ArrayBuffer(4), t = new Float32Array(e), n = new Uint32Array(e), r = /* @__PURE__ */ new Uint32Array(512), i = /* @__PURE__ */ new Uint32Array(512);
		for (let e = 0; e < 256; ++e) {
			let t = e - 127;
			t < -27 ? (r[e] = 0, r[e | 256] = 32768, i[e] = 24, i[e | 256] = 24) : t < -14 ? (r[e] = 1024 >> -t - 14, r[e | 256] = 1024 >> -t - 14 | 32768, i[e] = -t - 1, i[e | 256] = -t - 1) : t <= 15 ? (r[e] = t + 15 << 10, r[e | 256] = t + 15 << 10 | 32768, i[e] = 13, i[e | 256] = 13) : t < 128 ? (r[e] = 31744, r[e | 256] = 64512, i[e] = 24, i[e | 256] = 24) : (r[e] = 31744, r[e | 256] = 64512, i[e] = 13, i[e | 256] = 13);
		}
		let a = /* @__PURE__ */ new Uint32Array(2048), o = /* @__PURE__ */ new Uint32Array(64), s = /* @__PURE__ */ new Uint32Array(64);
		for (let e = 1; e < 1024; ++e) {
			let t = e << 13, n = 0;
			for (; !(t & 8388608);) t <<= 1, n -= 8388608;
			t &= -8388609, n += 947912704, a[e] = t | n;
		}
		for (let e = 1024; e < 2048; ++e) a[e] = 939524096 + (e - 1024 << 13);
		for (let e = 1; e < 31; ++e) o[e] = e << 23;
		o[31] = 1199570944, o[32] = 2147483648;
		for (let e = 33; e < 63; ++e) o[e] = 2147483648 + (e - 32 << 23);
		o[63] = 3347054592;
		for (let e = 1; e < 64; ++e) e !== 32 && (s[e] = 1024);
		return {
			floatView: t,
			uint32View: n,
			baseTable: r,
			shiftTable: i,
			mantissaTable: a,
			exponentTable: o,
			offsetTable: s
		};
	}
	function pm(e) {
		Math.abs(e) > 65504 && N$2(`DataUtils.toHalfFloat(): Value out of range.`), e = I$2(e, -65504, 65504), dm.floatView[0] = e;
		let t = dm.uint32View[0], n = t >> 23 & 511;
		return dm.baseTable[n] + ((t & 8388607) >> dm.shiftTable[n]);
	}
	function mm(e) {
		let t = e >> 10;
		return dm.uint32View[0] = dm.mantissaTable[dm.offsetTable[t] + (e & 1023)] + dm.exponentTable[t], dm.floatView[0];
	}
	var hm = class {
		static toHalfFloat(e) {
			return pm(e);
		}
		static fromHalfFloat(e) {
			return mm(e);
		}
	};
	typeof __THREE_DEVTOOLS__ < `u` && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent(`register`, { detail: { revision: `188` } })), typeof window < `u` && (window.__THREE__ ? N$2(`WARNING: Multiple instances of Three.js being imported.`) : window.__THREE__ = `188`);
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/libs/fflate.module.js
	var e$3 = {};
	var t$2 = (function(t, n, r, i) {
		var a = new Worker(e$3[n] || (e$3[n] = URL.createObjectURL(new Blob([t + `;addEventListener("error",function(e){e=e.error;postMessage({$e$:[e.message,e.code,e.stack]})})`], { type: `text/javascript` }))));
		return a.onmessage = function(e) {
			var t = e.data, n = t.$e$;
			if (n) {
				var r = Error(n[0]);
				r.code = n[1], r.stack = n[2], i(r, null);
			} else i(null, t);
		}, a.postMessage(r), a;
	});
	var n$4 = Uint8Array;
	var r$3 = Uint16Array;
	var i$5 = Int32Array;
	var a$3 = new n$4([
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		1,
		1,
		1,
		1,
		2,
		2,
		2,
		2,
		3,
		3,
		3,
		3,
		4,
		4,
		4,
		4,
		5,
		5,
		5,
		5,
		0,
		0,
		0,
		0
	]);
	var o$4 = new n$4([
		0,
		0,
		0,
		0,
		1,
		1,
		2,
		2,
		3,
		3,
		4,
		4,
		5,
		5,
		6,
		6,
		7,
		7,
		8,
		8,
		9,
		9,
		10,
		10,
		11,
		11,
		12,
		12,
		13,
		13,
		0,
		0
	]);
	var s$4 = new n$4([
		16,
		17,
		18,
		0,
		8,
		7,
		9,
		6,
		10,
		5,
		11,
		4,
		12,
		3,
		13,
		2,
		14,
		1,
		15
	]);
	var c$5 = function(e, t) {
		for (var n = new r$3(31), a = 0; a < 31; ++a) n[a] = t += 1 << e[a - 1];
		for (var o = new i$5(n[30]), a = 1; a < 30; ++a) for (var s = n[a]; s < n[a + 1]; ++s) o[s] = s - n[a] << 5 | a;
		return {
			b: n,
			r: o
		};
	};
	var l$3 = c$5(a$3, 2);
	var u$3 = l$3.b;
	var d$1 = l$3.r;
	u$3[28] = 258, d$1[258] = 28;
	for (var f$1 = c$5(o$4, 0), p$2 = f$1.b, m$3 = f$1.r, h$4 = new r$3(32768), g$5 = 0; g$5 < 32768; ++g$5) {
		var _$4 = (g$5 & 43690) >> 1 | (g$5 & 21845) << 1;
		_$4 = (_$4 & 52428) >> 2 | (_$4 & 13107) << 2, _$4 = (_$4 & 61680) >> 4 | (_$4 & 3855) << 4, h$4[g$5] = ((_$4 & 65280) >> 8 | (_$4 & 255) << 8) >> 1;
	}
	for (var v$3 = (function(e, t, n) {
		for (var i = e.length, a = 0, o = new r$3(t); a < i; ++a) e[a] && ++o[e[a] - 1];
		var s = new r$3(t);
		for (a = 1; a < t; ++a) s[a] = s[a - 1] + o[a - 1] << 1;
		var c;
		if (n) {
			c = new r$3(1 << t);
			var l = 15 - t;
			for (a = 0; a < i; ++a) if (e[a]) for (var u = a << 4 | e[a], d = t - e[a], f = s[e[a] - 1]++ << d, p = f | (1 << d) - 1; f <= p; ++f) c[h$4[f] >> l] = u;
		} else for (c = new r$3(i), a = 0; a < i; ++a) e[a] && (c[a] = h$4[s[e[a] - 1]++] >> 15 - e[a]);
		return c;
	}), y$3 = new n$4(288), g$5 = 0; g$5 < 144; ++g$5) y$3[g$5] = 8;
	for (var g$5 = 144; g$5 < 256; ++g$5) y$3[g$5] = 9;
	for (var g$5 = 256; g$5 < 280; ++g$5) y$3[g$5] = 7;
	for (var g$5 = 280; g$5 < 288; ++g$5) y$3[g$5] = 8;
	for (var b$3 = new n$4(32), g$5 = 0; g$5 < 32; ++g$5) b$3[g$5] = 5;
	var x$2 = v$3(y$3, 9, 0);
	var S$2 = v$3(y$3, 9, 1);
	var C$4 = v$3(b$3, 5, 0);
	var w$4 = v$3(b$3, 5, 1);
	var T$3 = function(e) {
		for (var t = e[0], n = 1; n < e.length; ++n) e[n] > t && (t = e[n]);
		return t;
	};
	var E$4 = function(e, t, n) {
		var r = t / 8 | 0;
		return (e[r] | e[r + 1] << 8) >> (t & 7) & n;
	};
	var ee$1 = function(e, t) {
		var n = t / 8 | 0;
		return (e[n] | e[n + 1] << 8 | e[n + 2] << 16) >> (t & 7);
	};
	var te$1 = function(e) {
		return (e + 7) / 8 | 0;
	};
	var D$4 = function(e, t, r) {
		return (t == null || t < 0) && (t = 0), (r == null || r > e.length) && (r = e.length), new n$4(e.subarray(t, r));
	};
	var O$1 = [
		`unexpected EOF`,
		`invalid block type`,
		`invalid length/literal`,
		`invalid distance`,
		`stream finished`,
		`no stream handler`,
		,
		`no callback`,
		`invalid UTF-8 data`,
		`invalid extra field`,
		`date not in range 1980-2099`,
		`filename too long`,
		`stream finishing`,
		`invalid zip data`,
		`comment too long`
	];
	var k$1 = function(e, t, n) {
		var r = Error(t || O$1[e]);
		if (r.code = e, Error.captureStackTrace && Error.captureStackTrace(r, k$1), !n) throw r;
		return r;
	};
	var A$2 = function(e, t, r, i) {
		var c = e.length, l = i ? i.length : 0, d = c * 8, f = !r, m = t.i, h = f || m != 2, g = t.f || 0, _ = t.p || 0, y = t.b || 0, b = t.l, x = t.d, C = t.m, O = t.n;
		if (!c || g && !b) return f ? new n$4(0) : r.subarray(0, t.b || 0);
		f && (r = new n$4(c * 3));
		var A = function(e) {
			var t = r.length;
			if (e > t) {
				var i = new n$4(Math.max(t * 2, e));
				i.set(r), r = i;
			}
		};
		do {
			if (!b) {
				g = E$4(e, _, 1);
				var j = E$4(e, _ + 1, 3);
				if (_ += 3, !j) {
					var M = te$1(_) + 4, N = e[M - 4] | e[M - 3] << 8, P = M + N;
					if (P > c) {
						m && k$1(0);
						break;
					}
					h && A(y + N), r.set(e.subarray(M, Math.min(P, M + r.length - y)), y), t.b = y += N, t.p = _ = P * 8, t.f = g;
					continue;
				}
				if (j == 1) b = S$2, x = w$4, C = 9, O = 5;
				else if (j == 2) {
					var ne = E$4(e, _, 31) + 257, re = E$4(e, _ + 10, 15) + 4, ie = ne + E$4(e, _ + 5, 31) + 1;
					_ += 14;
					for (var ae = new n$4(ie), oe = new n$4(19), F = 0; F < re; ++F) oe[s$4[F]] = E$4(e, _ + F * 3, 7);
					_ += re * 3;
					for (var I = T$3(oe), se = (1 << I) - 1, L = v$3(oe, I, 1), F = 0; F < ie;) {
						var R = L[E$4(e, _, se)];
						_ += R & 15;
						var M = R >> 4;
						if (M < 16) ae[F++] = M;
						else {
							var z = 0, B = 0;
							for (M == 16 ? (B = 3 + E$4(e, _, 3), _ += 2, z = ae[F - 1]) : M == 17 ? (B = 3 + E$4(e, _, 7), _ += 3) : M == 18 && (B = 11 + E$4(e, _, 127), _ += 7); B--;) ae[F++] = z;
						}
					}
					var V = ae.subarray(0, ne), H = ae.subarray(ne);
					C = T$3(V), O = T$3(H), b = v$3(V, C, 1), x = v$3(H, O, 1);
				} else k$1(1);
				if (_ > d) {
					m && k$1(0);
					break;
				}
			}
			h && A(y + 131072);
			for (var ce = (1 << C) - 1, le = (1 << O) - 1, U = _;; U = _) {
				var z = b[ee$1(e, _) & ce], W = z >> 4;
				if (_ += z & 15, _ > d) {
					m && k$1(0);
					break;
				}
				if (z || k$1(2), W < 256) r[y++] = W;
				else if (W == 256) {
					U = _, b = null;
					break;
				} else {
					var G = W - 254;
					if (W > 264) {
						var F = W - 257, K = a$3[F];
						G = E$4(e, _, (1 << K) - 1) + u$3[F], _ += K;
					}
					var q = x[ee$1(e, _) & le], J = q >> 4;
					q || k$1(3), _ += q & 15;
					var H = p$2[J];
					if (J > 3) {
						var K = o$4[J];
						H += ee$1(e, _) & (1 << K) - 1, _ += K;
					}
					if (_ > d) {
						m && k$1(0);
						break;
					}
					h && A(y + 131072);
					var ue = y + G;
					if (y < H) {
						var de = l - H, fe = Math.min(H, ue);
						for (de + y < 0 && k$1(3); y < fe; ++y) r[y] = i[de + y];
					}
					for (; y < ue; ++y) r[y] = r[y - H];
				}
			}
			t.l = b, t.p = U, t.b = y, t.f = g, b && (g = 1, t.m = C, t.d = x, t.n = O);
		} while (!g && (h || y < r.length));
		return y != r.length && f ? D$4(r, 0, y) : r.subarray(0, y);
	};
	var j$1 = function(e, t, n) {
		n <<= t & 7;
		var r = t / 8 | 0;
		e[r] |= n, e[r + 1] |= n >> 8;
	};
	var M$1 = function(e, t, n) {
		n <<= t & 7;
		var r = t / 8 | 0;
		e[r] |= n, e[r + 1] |= n >> 8, e[r + 2] |= n >> 16;
	};
	var N$1 = function(e, t) {
		for (var i = [], a = 0; a < e.length; ++a) e[a] && i.push({
			s: a,
			f: e[a]
		});
		var o = i.length, s = i.slice();
		if (o <= 1) {
			var c = o && i[0].s, l = new n$4(c + 1);
			return l[c] = 1, {
				t: l,
				l: 1
			};
		}
		i.sort(function(e, t) {
			return e.f - t.f;
		}), i.push({
			s: -1,
			f: 25001
		});
		var u = i[0], d = i[1], f = 0, p = 1, m = 2;
		for (i[0] = {
			s: -1,
			f: u.f + d.f,
			l: u,
			r: d
		}; p != o - 1;) u = i[i[f].f < i[m].f ? f++ : m++], d = i[f != p && i[f].f < i[m].f ? f++ : m++], i[p++] = {
			s: -1,
			f: u.f + d.f,
			l: u,
			r: d
		};
		for (var h = s[0].s, a = 1; a < o; ++a) s[a].s > h && (h = s[a].s);
		var g = new r$3(h + 1), _ = P$1(i[p - 1], g, 0);
		if (_ > t) {
			var a = 0, v = 0, y = _ - t, b = 1 << y;
			for (s.sort(function(e, t) {
				return g[t.s] - g[e.s] || e.f - t.f;
			}); a < o; ++a) {
				var x = s[a].s;
				if (g[x] > t) v += b - (1 << _ - g[x]), g[x] = t;
				else break;
			}
			for (v >>= y; v > 0;) {
				var S = s[a].s;
				g[S] < t ? v -= 1 << t - g[S]++ - 1 : ++a;
			}
			for (; a >= 0 && v; --a) {
				var C = s[a].s;
				g[C] == t && (--g[C], ++v);
			}
			_ = t;
		}
		return {
			t: new n$4(g),
			l: _
		};
	};
	var P$1 = function(e, t, n) {
		return e.s == -1 ? Math.max(P$1(e.l, t, n + 1), P$1(e.r, t, n + 1)) : t[e.s] = n;
	};
	var ne = function(e) {
		for (var t = e.length; t && !e[--t];);
		for (var n = new r$3(++t), i = 0, a = e[0], o = 1, s = function(e) {
			n[i++] = e;
		}, c = 1; c <= t; ++c) if (e[c] == a && c != t) ++o;
		else {
			if (!a && o > 2) {
				for (; o > 138; o -= 138) s(32754);
				o > 2 && (s(o > 10 ? o - 11 << 5 | 28690 : o - 3 << 5 | 12305), o = 0);
			} else if (o > 3) {
				for (s(a), --o; o > 6; o -= 6) s(8304);
				o > 2 && (s(o - 3 << 5 | 8208), o = 0);
			}
			for (; o--;) s(a);
			o = 1, a = e[c];
		}
		return {
			c: n.subarray(0, i),
			n: t
		};
	};
	var re = function(e, t) {
		for (var n = 0, r = 0; r < t.length; ++r) n += e[r] * t[r];
		return n;
	};
	var ie = function(e, t, n) {
		var r = n.length, i = te$1(t + 2);
		e[i] = r, e[i + 1] = r >> 8, e[i + 2] = e[i] ^ 255, e[i + 3] = e[i + 1] ^ 255;
		for (var a = 0; a < r; ++a) e[i + a + 4] = n[a];
		return (i + 4 + r) * 8;
	};
	var ae = function(e, t, n, i, c, l, u, d, f, p, m) {
		j$1(t, m++, n), ++c[256];
		for (var h = N$1(c, 15), g = h.t, _ = h.l, S = N$1(l, 15), w = S.t, T = S.l, E = ne(g), ee = E.c, te = E.n, D = ne(w), O = D.c, k = D.n, A = new r$3(19), P = 0; P < ee.length; ++P) ++A[ee[P] & 31];
		for (var P = 0; P < O.length; ++P) ++A[O[P] & 31];
		for (var ae = N$1(A, 7), oe = ae.t, F = ae.l, I = 19; I > 4 && !oe[s$4[I - 1]]; --I);
		var se = p + 5 << 3, L = re(c, y$3) + re(l, b$3) + u, R = re(c, g) + re(l, w) + u + 14 + 3 * I + re(A, oe) + 2 * A[16] + 3 * A[17] + 7 * A[18];
		if (f >= 0 && se <= L && se <= R) return ie(t, m, e.subarray(f, f + p));
		var z, B, V, H;
		if (j$1(t, m, 1 + (R < L)), m += 2, R < L) {
			z = v$3(g, _, 0), B = g, V = v$3(w, T, 0), H = w;
			var ce = v$3(oe, F, 0);
			j$1(t, m, te - 257), j$1(t, m + 5, k - 1), j$1(t, m + 10, I - 4), m += 14;
			for (var P = 0; P < I; ++P) j$1(t, m + 3 * P, oe[s$4[P]]);
			m += 3 * I;
			for (var le = [ee, O], U = 0; U < 2; ++U) for (var W = le[U], P = 0; P < W.length; ++P) {
				var G = W[P] & 31;
				j$1(t, m, ce[G]), m += oe[G], G > 15 && (j$1(t, m, W[P] >> 5 & 127), m += W[P] >> 12);
			}
		} else z = x$2, B = y$3, V = C$4, H = b$3;
		for (var P = 0; P < d; ++P) {
			var K = i[P];
			if (K > 255) {
				var G = K >> 18 & 31;
				M$1(t, m, z[G + 257]), m += B[G + 257], G > 7 && (j$1(t, m, K >> 23 & 31), m += a$3[G]);
				var q = K & 31;
				M$1(t, m, V[q]), m += H[q], q > 3 && (M$1(t, m, K >> 5 & 8191), m += o$4[q]);
			} else M$1(t, m, z[K]), m += B[K];
		}
		return M$1(t, m, z[256]), m + B[256];
	};
	var oe = new i$5([
		65540,
		131080,
		131088,
		131104,
		262176,
		1048704,
		1048832,
		2114560,
		2117632
	]);
	var F$1 = new n$4(0);
	var I$1 = function(e, t, s, c, l, u) {
		var f = u.z == null ? e.length : u.z, p = new n$4(c + f + 5 * (1 + Math.ceil(f / 7e3)) + l), h = p.subarray(c, p.length - l), g = u.l, _ = (u.r || 0) & 7, v = u.w || 0;
		if (t) {
			_ && (h[0] = u.r >> 3);
			for (var y = oe[t - 1], b = y >> 13, x = y & 8191, S = (1 << s) - 1, C = u.p || new r$3(32768), w = u.h || new r$3(S + 1), T = Math.ceil(s / 3), E = 2 * T, ee = function(t) {
				return (e[t] ^ e[t + 1] << T ^ e[t + 2] << E) & S;
			}, O = new i$5(25e3), k = new r$3(288), A = new r$3(32), j = 0, M = 0, N = u.i || 0, P = 0, ne = v; N + 2 < f; ++N) {
				var re = ee(N), F = N & 32767, I = w[re];
				if (C[F] = I, w[re] = F, v <= N) {
					var se = f - N;
					if ((j > 7e3 || P > 24576) && (se > 423 || !g)) {
						_ = ae(e, h, 0, O, k, A, M, P, ne, N - ne, _), P = j = M = 0, ne = N;
						for (var L = 0; L < 286; ++L) k[L] = 0;
						for (var L = 0; L < 30; ++L) A[L] = 0;
					}
					var R = 2, z = 0, B = x, V = F - I & 32767;
					if (se > 2 && re == ee(N - V)) for (var H = Math.min(b, se) - 1, ce = Math.min(32767, N), le = Math.min(258, se); V <= ce && --B && F != I;) {
						if (e[N + R] == e[N + R - V]) {
							for (var U = 0; U < le && e[N + U] == e[N + U - V]; ++U);
							if (U > R) {
								if (R = U, z = V, U > H) break;
								for (var W = Math.min(V, U - 2), G = 0, L = 0; L < W; ++L) {
									var K = N - V + L & 32767, q = K - C[K] & 32767;
									q > G && (G = q, I = K);
								}
							}
						}
						F = I, I = C[F], V += F - I & 32767;
					}
					if (z) {
						O[P++] = 268435456 | d$1[R] << 18 | m$3[z];
						var J = d$1[R] & 31, ue = m$3[z] & 31;
						M += a$3[J] + o$4[ue], ++k[257 + J], ++A[ue], v = N + R, ++j;
					} else O[P++] = e[N], ++k[e[N]];
				}
			}
			for (N = Math.max(N, v); N < f; ++N) O[P++] = e[N], ++k[e[N]];
			_ = ae(e, h, g, O, k, A, M, P, ne, N - ne, _), g || (u.r = _ & 7 | h[_ / 8 | 0] << 3, _ -= 7, u.h = w, u.p = C, u.i = N);
		} else {
			for (var de = Math.max(f, v + g), N = v; N < de; N += 65535) {
				var fe = N + 65535;
				fe >= f && (h[_ / 8 | 0] = g, fe = f), _ = ie(h, _ + 1, e.subarray(N, fe));
			}
			u.i = f;
		}
		return D$4(p, 0, c + te$1(_) + l);
	};
	var se$1 = (function() {
		for (var e = /* @__PURE__ */ new Int32Array(256), t = 0; t < 256; ++t) {
			for (var n = t, r = 9; --r;) n = (n & 1 && -306674912) ^ n >>> 1;
			e[t] = n;
		}
		return e;
	})();
	var L$1 = function() {
		var e = -1;
		return {
			p: function(t) {
				for (var n = e, r = 0; r < t.length; ++r) n = se$1[n & 255 ^ t[r]] ^ n >>> 8;
				e = n;
			},
			d: function() {
				return ~e;
			}
		};
	};
	var R$2 = function() {
		var e = 1, t = 0;
		return {
			p: function(n) {
				for (var r = e, i = t, a = n.length | 0, o = 0; o != a;) {
					for (var s = Math.min(o + 2655, a); o < s; ++o) i += r += n[o];
					r = (r & 65535) + 15 * (r >> 16), i = (i & 65535) + 15 * (i >> 16);
				}
				e = r, t = i;
			},
			d: function() {
				return e %= 65521, t %= 65521, (e & 255) << 24 | (e & 65280) << 8 | (t & 255) << 8 | t >> 8;
			}
		};
	};
	var z$3 = function(e, t, r, i, a) {
		if (!a && (a = { l: 1 }, t.dictionary)) {
			var o = t.dictionary.subarray(-32768), s = new n$4(o.length + e.length);
			s.set(o), s.set(e, o.length), e = s, a.w = o.length;
		}
		return I$1(e, t.level == null ? 6 : t.level, t.mem == null ? a.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(e.length))) * 1.5) : 20 : 12 + t.mem, r, i, a);
	};
	var B$4 = function(e, t) {
		var n = {};
		for (var r in e) n[r] = e[r];
		for (var r in t) n[r] = t[r];
		return n;
	};
	var V$4 = function(e, t, n) {
		for (var r = e(), i = e.toString(), a = i.slice(i.indexOf(`[`) + 1, i.lastIndexOf(`]`)).replace(/\s+/g, ``).split(`,`), o = 0; o < r.length; ++o) {
			var s = r[o], c = a[o];
			if (typeof s == `function`) {
				t += `;` + c + `=`;
				var l = s.toString();
				if (s.prototype) {
					if (l.indexOf(`[native code]`) != -1) {
						var u = l.indexOf(` `, 8) + 1;
						t += l.slice(u, l.indexOf(`(`, u));
					} else for (var d in t += l, s.prototype) t += `;` + c + `.prototype.` + d + `=` + s.prototype[d].toString();
				} else t += l;
			} else n[c] = s;
		}
		return t;
	};
	var H$3 = [];
	var ce$1 = function(e, n, r, i, a) {
		if (!H$3[i]) {
			for (var o = ``, s = {}, c = 0; c < e.length; ++c) o = V$4(e[c], o, s);
			H$3[i] = {
				c: o,
				e: s
			};
		}
		var l = B$4({}, H$3[i].e);
		return t$2(H$3[i].c + `;$x$=` + r.toString() + `;onmessage=function(e){for(var k in e.data)self[k]=e.data[k];` + n + `}`, i, l, a);
	};
	var le$1 = function() {
		return [
			n$4,
			r$3,
			i$5,
			a$3,
			o$4,
			s$4,
			u$3,
			p$2,
			S$2,
			w$4,
			h$4,
			O$1,
			v$3,
			T$3,
			E$4,
			ee$1,
			te$1,
			D$4,
			k$1,
			A$2,
			inflateSync,
			J$2,
			ue$1
		];
	};
	var U$2 = function() {
		return [
			n$4,
			r$3,
			i$5,
			a$3,
			o$4,
			s$4,
			d$1,
			m$3,
			x$2,
			y$3,
			C$4,
			b$3,
			h$4,
			oe,
			F$1,
			v$3,
			j$1,
			M$1,
			N$1,
			P$1,
			ne,
			re,
			ie,
			ae,
			te$1,
			D$4,
			I$1,
			z$3,
			deflateSync,
			J$2
		];
	};
	var G$2 = function() {
		return [ge, _e];
	};
	var q$2 = function() {
		return [be];
	};
	var J$2 = function(e) {
		return postMessage(e, [e.buffer]);
	};
	var ue$1 = function(e) {
		return e && {
			out: e.size && new n$4(e.size),
			dictionary: e.dictionary
		};
	};
	var fe$1 = function(e, t, n, r, i, a, o) {
		var s = 0, c = ce$1(e, `var s;onmessage=function(e){var m=e.data;Array.isArray(m)?m[0]?(s.push(m[0],m[1]),postMessage([m[0].length])):s.flush(m[1]):(s=$x$(m)).ondata=function(d,f){postMessage([d,f],[d.buffer])}}`, r, i, function(e, n) {
			t.ondata || k$1(5), e ? (c.terminate(), t.ondata(e, null, null)) : Array.isArray(n) ? n.length == 1 ? (t.queuedSize -= n[0], t.ondrain && t.ondrain(n[0]), s == 3 && !t.queuedSize && c.terminate()) : (n[1] && (s |= 2), t.ondata(e, n[0], n[1])) : o(n);
		});
		c.postMessage(n), t.queuedSize = 0, t.push = function(e, n) {
			t.ondata || k$1(5), s && t.ondata(k$1(4, 0, 1), null, null), t.queuedSize += e.length, n && (s |= 1), c.postMessage([e, n], Object.prototype.toString.call(e.buffer) == `[object ArrayBuffer]` ? [e.buffer] : []);
		}, t.terminate = function() {
			c.terminate();
		}, a && (t.flush = function(e) {
			c.postMessage([0, e]);
		});
	};
	var Y$2 = function(e, t) {
		return e[t] | e[t + 1] << 8;
	};
	var X$2 = function(e, t) {
		return (e[t] | e[t + 1] << 8 | e[t + 2] << 16 | e[t + 3] << 24) >>> 0;
	};
	var pe$1 = function(e, t) {
		return X$2(e, t) + X$2(e, t + 4) * 4294967296;
	};
	var Z$2 = function(e, t, n) {
		for (; n; ++t) e[t] = n, n >>>= 8;
	};
	var me$1 = function(e, t, n) {
		for (; n; ++t) n -= e[t] = n % 256, n /= 256;
	};
	var he = function(e, t) {
		var n = t.filename;
		if (e[0] = 31, e[1] = 139, e[2] = 8, e[8] = t.level < 2 ? 4 : t.level == 9 ? 2 : 0, e[9] = 3, t.mtime != 0 && Z$2(e, 4, Math.floor(new Date(t.mtime || Date.now()) / 1e3)), n) {
			e[3] = 8;
			for (var r = 0; r <= n.length; ++r) e[r + 10] = n.charCodeAt(r);
		}
	};
	var ge = function(e) {
		(e[0] != 31 || e[1] != 139 || e[2] != 8) && k$1(6, `invalid gzip data`);
		var t = e[3], n = 10;
		t & 4 && (n += (e[10] | e[11] << 8) + 2);
		for (var r = (t >> 3 & 1) + (t >> 4 & 1); r > 0; r -= !e[n++]);
		return n + (t & 2);
	};
	var _e = function(e) {
		var t = e.length;
		return (e[t - 4] | e[t - 3] << 8 | e[t - 2] << 16 | e[t - 1] << 24) >>> 0;
	};
	var ve = function(e) {
		return 10 + (e.filename ? e.filename.length + 1 : 0);
	};
	var ye = function(e, t) {
		var n = t.level, r = n == 0 ? 0 : n < 6 ? 1 : n == 9 ? 3 : 2;
		if (e[0] = 120, e[1] = r << 6 | (t.dictionary && 32), e[1] |= 31 - (e[0] << 8 | e[1]) % 31, t.dictionary) {
			var i = R$2();
			i.p(t.dictionary), Z$2(e, 2, i.d());
		}
	};
	var be = function(e, t) {
		return ((e[0] & 15) != 8 || e[0] >> 4 > 7 || (e[0] << 8 | e[1]) % 31) && k$1(6, `invalid zlib data`), (e[1] >> 5 & 1) == +!t && k$1(6, `invalid zlib data: ` + (e[1] & 32 ? `need` : `unexpected`) + ` dictionary`), (e[1] >> 3 & 4) + 2;
	};
	function xe(e, t) {
		return typeof e == `function` && (t = e, e = {}), this.ondata = t, e;
	}
	var Q$2 = function() {
		function e(e, t) {
			if (typeof e == `function` && (t = e, e = {}), this.ondata = t, this.o = e || {}, this.s = {
				l: 0,
				z: 0
			}, this.b = new n$4(98304), this.o.dictionary) {
				var r = this.o.dictionary.subarray(-32768);
				this.b.set(r), this.s.z = this.s.w = r.length;
			}
		}
		return e.prototype.p = function(e, t) {
			this.ondata(z$3(e, this.o, 0, 0, this.s), t);
		}, e.prototype.push = function(e, t) {
			this.ondata || k$1(5), this.s.l && k$1(4);
			var r = e.length + this.s.z;
			if (r > this.b.length) {
				if (r > 2 * this.b.length - 32768) {
					var i = new n$4(r & -32768);
					i.set(this.b.subarray(0, this.s.z)), this.b = i;
				}
				var a = this.b.length - this.s.z;
				this.b.set(e.subarray(0, a), this.s.z), this.s.z = this.b.length, this.p(this.b, !1), this.b.set(this.b.subarray(-32768)), this.b.set(e.subarray(a), 32768), this.s.z = e.length - a + 32768, this.s.i = 32766, this.s.w = 32768;
			} else this.b.set(e, this.s.z), this.s.z += e.length;
			this.s.l = t & 1, (this.s.z > this.s.w + 8191 || t) && (this.p(this.b, t || !1), this.s.w = this.s.i, this.s.i -= 2), t && (this.s = this.o = { l: 1 }, this.b = F$1);
		}, e.prototype.flush = function(e) {
			if (this.ondata || k$1(5), this.s.l && k$1(4), this.p(this.b, !1), this.s.w = this.s.i, this.s.i -= 2, e) {
				var t = new n$4(6);
				t[0] = this.s.r >> 3;
				var r = ie(t, (this.s.r & 7) + 1, F$1);
				this.s.r = 0, this.ondata(t.subarray(0, r >> 3), !1);
			}
		}, e;
	}();
	var Se = function() {
		function e(e, t) {
			fe$1([U$2, function() {
				return [Q$2];
			}], this, xe.call(this, e, t), function(e) {
				return new Q$2(e);
			}, 6, 1);
		}
		return e;
	}();
	function deflateSync(e, t) {
		return z$3(e, t || {}, 0, 0);
	}
	var $$2 = function() {
		function e(e, t) {
			typeof e == `function` && (t = e, e = {}), this.ondata = t;
			var r = e && e.dictionary && e.dictionary.subarray(-32768);
			this.s = {
				i: 0,
				b: r ? r.length : 0
			}, this.o = new n$4(32768), this.p = new n$4(0), r && this.o.set(r);
		}
		return e.prototype.e = function(e) {
			if (this.ondata || k$1(5), this.d && k$1(4), !this.p.length) this.p = e;
			else if (e.length) {
				var t = new n$4(this.p.length + e.length);
				t.set(this.p), t.set(e, this.p.length), this.p = t;
			}
		}, e.prototype.c = function(e) {
			this.s.i = +(this.d = e || !1);
			var t = this.s.b, r = A$2(this.p, this.s, this.o);
			if (this.ondata(D$4(r, t, this.s.b), this.d), this.o = new n$4(r.buffer, r.byteOffset), this.s.b > 262144) {
				var i = this.o.subarray(this.s.b - 32768, this.s.b);
				this.o.length > 1048575 && (this.o = new n$4(524288)), this.o.set(i), this.s.b = 32768;
			}
			this.p = D$4(this.p, this.s.p / 8 | 0), this.s.p &= 7;
		}, e.prototype.push = function(e, t) {
			this.e(e), this.c(t);
		}, e;
	}();
	var Ce = function() {
		function e(e, t) {
			fe$1([le$1, function() {
				return [$$2];
			}], this, xe.call(this, e, t), function(e) {
				return new $$2(e);
			}, 7, 0);
		}
		return e;
	}();
	function inflateSync(e, t) {
		return A$2(e, { i: 2 }, t && t.out, t && t.dictionary);
	}
	(function() {
		function e(e, t) {
			this.c = L$1(), this.l = 0, this.v = 1, Q$2.call(this, e, t);
		}
		return e.prototype.push = function(e, t) {
			this.c.p(e), this.l += e.length, Q$2.prototype.push.call(this, e, t);
		}, e.prototype.p = function(e, t) {
			var n = z$3(e, this.o, this.v && ve(this.o), t && 8, this.s);
			this.v &&= (he(n, this.o), 0), t && (Z$2(n, n.length - 8, this.c.d()), Z$2(n, n.length - 4, this.l)), this.ondata(n, t);
		}, e.prototype.flush = function(e) {
			Q$2.prototype.flush.call(this, e);
		}, e;
	})();
	var Ee = function() {
		function e(e, t) {
			this.v = 1, this.r = 0, $$2.call(this, e, t);
		}
		return e.prototype.push = function(e, t) {
			for (;;) {
				if ($$2.prototype.e.call(this, e), this.r += e.length, this.v) {
					var r = this.p.subarray(this.v - 1), i = r.length > 3 ? ge(r) : 4;
					if (i > r.length) {
						if (!t) return;
					} else this.v > 1 && this.onmember && this.onmember(this.r - r.length);
					this.p = r.subarray(i), this.v = 0;
				}
				if ($$2.prototype.c.call(this, 0), !this.s.f || this.s.l) break;
				this.v = te$1(this.s.p) + 9, this.s = { i: 0 }, this.o = new n$4(0), e = new n$4(0);
			}
			t && $$2.prototype.c.call(this, t);
		}, e;
	}();
	var De = function() {
		function e(e, t) {
			var n = this;
			fe$1([
				le$1,
				G$2,
				function() {
					return [$$2, Ee];
				}
			], this, xe.call(this, e, t), function(e) {
				var t = new Ee(e);
				return t.onmember = function(e) {
					return postMessage(e);
				}, t;
			}, 9, 0, function(e) {
				return n.onmember && n.onmember(e);
			});
		}
		return e;
	}();
	(function() {
		function e(e, t) {
			this.c = R$2(), this.v = 1, Q$2.call(this, e, t);
		}
		return e.prototype.push = function(e, t) {
			this.c.p(e), Q$2.prototype.push.call(this, e, t);
		}, e.prototype.p = function(e, t) {
			var n = z$3(e, this.o, this.v && (this.o.dictionary ? 6 : 2), t && 4, this.s);
			this.v &&= (ye(n, this.o), 0), t && Z$2(n, n.length - 4, this.c.d()), this.ondata(n, t);
		}, e.prototype.flush = function(e) {
			Q$2.prototype.flush.call(this, e);
		}, e;
	})();
	var Ae = function() {
		function e(e, t) {
			$$2.call(this, e, t), this.v = e && e.dictionary ? 2 : 1;
		}
		return e.prototype.push = function(e, t) {
			if ($$2.prototype.e.call(this, e), this.v) {
				if (this.p.length < 6 && !t) return;
				this.p = this.p.subarray(be(this.p, this.v - 1)), this.v = 0;
			}
			t && (this.p.length < 4 && k$1(6, `invalid zlib data`), this.p = this.p.subarray(0, -4)), $$2.prototype.c.call(this, t);
		}, e;
	}();
	var je = function() {
		function e(e, t) {
			fe$1([
				le$1,
				q$2,
				function() {
					return [$$2, Ae];
				}
			], this, xe.call(this, e, t), function(e) {
				return new Ae(e);
			}, 11, 0);
		}
		return e;
	}();
	function unzlibSync(e, t) {
		return A$2(e.subarray(be(e, t && t.dictionary), -4), { i: 2 }, t && t.out, t && t.dictionary);
	}
	var Me = function() {
		function e(e, t) {
			this.o = xe.call(this, e, t) || {}, this.G = Ee, this.I = $$2, this.Z = Ae;
		}
		return e.prototype.i = function() {
			var e = this;
			this.s.ondata = function(t, n) {
				e.ondata(t, n);
			};
		}, e.prototype.push = function(e, t) {
			if (this.ondata || k$1(5), this.s) this.s.push(e, t);
			else {
				if (this.p && this.p.length) {
					var r = new n$4(this.p.length + e.length);
					r.set(this.p), r.set(e, this.p.length), this.p = r;
				} else this.p = e;
				(this.p.length > 2 || t) && (this.s = this.p[0] == 31 && this.p[1] == 139 && this.p[2] == 8 ? new this.G(this.o) : (this.p[0] & 15) != 8 || this.p[0] >> 4 > 7 || (this.p[0] << 8 | this.p[1]) % 31 ? new this.I(this.o) : new this.Z(this.o), this.i(), this.s.push(this.p, t), this.p = null);
			}
		}, e;
	}();
	(function() {
		function e(e, t) {
			Me.call(this, e, t), this.queuedSize = 0, this.G = De, this.I = Ce, this.Z = je;
		}
		return e.prototype.i = function() {
			var e = this;
			this.s.ondata = function(t, n, r) {
				e.ondata(t, n, r);
			}, this.s.ondrain = function(t) {
				e.queuedSize -= t, e.ondrain && e.ondrain(t);
			};
		}, e.prototype.push = function(e, t) {
			this.queuedSize += e.length, Me.prototype.push.call(this, e, t);
		}, e;
	})();
	var Fe = typeof TextEncoder < `u` && new TextEncoder();
	var Ie = typeof TextDecoder < `u` && new TextDecoder();
	var Le = 0;
	try {
		Ie.decode(F$1, { stream: !0 }), Le = 1;
	} catch {}
	var Re = function(e) {
		for (var t = ``, n = 0;;) {
			var r = e[n++], i = (r > 127) + (r > 223) + (r > 239);
			if (n + i > e.length) return {
				s: t,
				r: D$4(e, n - 1)
			};
			i ? i == 3 ? (r = ((r & 15) << 18 | (e[n++] & 63) << 12 | (e[n++] & 63) << 6 | e[n++] & 63) - 65536, t += String.fromCharCode(55296 | r >> 10, 56320 | r & 1023)) : i & 1 ? t += String.fromCharCode((r & 31) << 6 | e[n++] & 63) : t += String.fromCharCode((r & 15) << 12 | (e[n++] & 63) << 6 | e[n++] & 63) : t += String.fromCharCode(r);
		}
	};
	(function() {
		function e(e) {
			this.ondata = e, Le ? this.t = new TextDecoder() : this.p = F$1;
		}
		return e.prototype.push = function(e, t) {
			if (this.ondata || k$1(5), t = !!t, this.t) this.ondata(this.t.decode(e, { stream: !0 }), t), t && (this.t.decode().length && k$1(8), this.t = null);
			else {
				this.p || k$1(4);
				var r = new n$4(this.p.length + e.length);
				r.set(this.p), r.set(e, this.p.length);
				var i = Re(r), a = i.s, o = i.r;
				t ? (o.length && k$1(8), this.p = null) : this.p = o, this.ondata(a, t);
			}
		}, e;
	})();
	(function() {
		function e(e) {
			this.ondata = e, this.p = ``;
		}
		return e.prototype.push = function(e, t) {
			if (this.ondata || k$1(5), this.d && k$1(4), e = this.p + e, e && !t) {
				var n = e.length - ((e.charCodeAt(e.length - 1) & 64512) == 55296);
				this.p = e.slice(n), e = e.slice(0, n);
			}
			this.ondata(strToU8(e), this.d = t || !1);
		}, e;
	})();
	function strToU8(e, t) {
		if (t) {
			for (var r = new n$4(e.length), i = 0; i < e.length; ++i) r[i] = e.charCodeAt(i);
			return r;
		}
		if (Fe) return Fe.encode(e);
		for (var a = e.length, o = new n$4(e.length + (e.length >> 1)), s = 0, c = function(e) {
			o[s++] = e;
		}, i = 0; i < a; ++i) {
			if (s + 5 > o.length) {
				var l = new n$4(s + 8 + (a - i << 1));
				l.set(o), o = l;
			}
			var u = e.charCodeAt(i);
			u < 128 || t ? c(u) : u < 2048 ? (c(192 | u >> 6), c(128 | u & 63)) : u > 55295 && u < 57344 ? (u = 65536 + ((u & 1023) << 10) | e.charCodeAt(++i) & 1023, c(240 | u >> 18), c(128 | u >> 12 & 63), c(128 | u >> 6 & 63), c(128 | u & 63)) : (c(224 | u >> 12), c(128 | u >> 6 & 63), c(128 | u & 63));
		}
		return D$4(o, 0, s);
	}
	function strFromU8(e, t) {
		if (t) {
			for (var n = ``, r = 0; r < e.length; r += 16384) n += String.fromCharCode.apply(null, e.subarray(r, r + 16384));
			return n;
		}
		if (Ie) return Ie.decode(e);
		var i = Re(e), a = i.s, n = i.r;
		return n.length && k$1(8), a;
	}
	var Ve = function(e) {
		return e == 1 ? 3 : e < 6 ? 2 : +(e == 9);
	};
	var He = function(e, t) {
		return t + 30 + Y$2(e, t + 26) + Y$2(e, t + 28);
	};
	var Ue = function(e, t, n) {
		return t ? strFromU8(e) : n ? n(e) : strFromU8(e, !0);
	};
	var We = function(e) {
		return new Date((e >> 25) + 1980, (e >> 21 & 15) - 1, e >> 16 & 31, e >> 11 & 31, e >> 5 & 63, (e & 31) << 1);
	};
	var Ge = function(e, t, n) {
		var r = Y$2(e, t + 28), i = Y$2(e, t + 30), a = Ue(e.subarray(t + 46, t + 46 + r), Y$2(e, t + 8) & 2048, n), o = t + 46 + r, s = Ke(e, o, i, X$2(e, t + 20), X$2(e, t + 24), X$2(e, t + 42)), c = s[0], l = s[1], u = s[2];
		return [
			Y$2(e, t + 10),
			We(X$2(e, t + 12)),
			c,
			l,
			a,
			o + i + Y$2(e, t + 32),
			X$2(e, t + 38),
			u
		];
	};
	var Ke = function(e, t, n, r, i, a) {
		var o = r == 4294967295, s = i == 4294967295, c = a == 4294967295, l = t + n;
		if (o + s + c) {
			for (; t + 4 < l; t += 4 + Y$2(e, t + 2)) if (Y$2(e, t) == 1) return [
				o ? pe$1(e, t + 4 + 8 * s) : r,
				s ? pe$1(e, t + 4) : i,
				c ? pe$1(e, t + 4 + 8 * (s + o)) : a,
				1
			];
		}
		return [
			r,
			i,
			a,
			0
		];
	};
	var qe = function(e) {
		var t = 0;
		if (e) for (var n in e) {
			var r = e[n].length;
			t += r + 4;
		}
		return t > 65535 && k$1(9), t;
	};
	var Je = function(e, t, n) {
		return Math.max(e, t, n) > 4294967295 ? n < 0 ? 20 : 28 : 0;
	};
	var Ye = function(e, t, r, i, a, o, s, c) {
		var l = i.length, u = c && c.length, d = r.extra, f = r.size;
		d && d[1] && k$1(9), Z$2(e, t, s >= 0 ? 33639248 : 67324752), t += 4, s >= 0 && (e[t++] = 20, e[t++] = r.os), e[t] = 20, t += 2, e[t++] = r.flag << 1 | (o < 0 && 8), e[t++] = a && 8, e[t++] = r.compression, e[t++] = r.compression >> 8;
		var p = new Date(r.mtime == null ? Date.now() : r.mtime), m = p.getFullYear() - 1980;
		if ((m < 0 || m > 119) && k$1(10), Z$2(e, t, m << 25 | p.getMonth() + 1 << 21 | p.getDate() << 16 | p.getHours() << 11 | p.getMinutes() << 5 | p.getSeconds() >> 1), t += 4, o >= 0) {
			var h = Je(f, o, s);
			if (h) {
				var g = new n$4(h - 4);
				d = B$4(d || {}, { 1: g }), me$1(g, 0, f), me$1(g, 8, o), s >= 0 && (me$1(g, 16, s), s = 4294967295), f = o = 4294967295;
			}
			Z$2(e, t, r.crc), Z$2(e, t + 4, o), Z$2(e, t + 8, f);
		}
		for (var _ in Z$2(e, t + 12, l), Z$2(e, t + 14, qe(d)), t += 16, s >= 0 && (Z$2(e, t, u), Z$2(e, t + 6, r.attrs), Z$2(e, t + 10, s), t += 14), e.set(i, t), t += l, d) {
			var v = d[_], y = v.length;
			Z$2(e, t, +_), Z$2(e, t + 2, y), e.set(v, t + 4), t += 4 + y;
		}
		return u && (e.set(c, t), t += u), t;
	};
	var Xe = function(e, t) {
		return e > 65535 || t > 4294967295 ? 98 : 22;
	};
	var Ze = function(e, t, n, r, i, a) {
		(r > 65535 || a > 4294967295) && (Z$2(e, t, 101075792), e[t + 4] = 44, e[t + 12] = e[t + 14] = 45, me$1(e, t + 24, r), me$1(e, t + 32, r), me$1(e, t + 40, i), me$1(e, t + 48, a), Z$2(e, t + 56, 117853008), me$1(e, t + 64, t + n), e[t + 72] = 1, r = 65535, i = a = 4294967295, t += 76), Z$2(e, t, 101010256), Z$2(e, t + 8, r), Z$2(e, t + 10, r), Z$2(e, t + 12, i), Z$2(e, t + 16, a);
	};
	var Qe = function() {
		function e(e) {
			this.filename = e, this.c = L$1(), this.size = 0, this.compression = 0;
		}
		return e.prototype.process = function(e, t) {
			this.ondata(null, e, t);
		}, e.prototype.push = function(e, t) {
			this.ondata || k$1(5), this.c.p(e), this.size += e.length, t && (this.crc = this.c.d()), this.process(e, t || !1);
		}, e;
	}();
	(function() {
		function e(e, t) {
			var n = this;
			t ||= {}, Qe.call(this, e), this.d = new Q$2(t, function(e, t) {
				n.ondata(null, e, t);
			}), this.compression = 8, this.flag = Ve(t.level);
		}
		return e.prototype.process = function(e, t) {
			try {
				this.d.push(e, t);
			} catch (e) {
				this.ondata(e, null, null);
			}
		}, e.prototype.push = function(e, t) {
			Qe.prototype.push.call(this, e, t);
		}, e;
	})();
	(function() {
		function e(e, t) {
			var n = this;
			t ||= {}, Qe.call(this, e), this.d = new Se(t, function(e, t, r) {
				n.ondata(e, t, r);
			}), this.compression = 8, this.flag = Ve(t.level), this.terminate = this.d.terminate;
		}
		return e.prototype.process = function(e, t) {
			this.d.push(e, t);
		}, e.prototype.push = function(e, t) {
			Qe.prototype.push.call(this, e, t);
		}, e;
	})();
	(function() {
		function e(e) {
			this.ondata = e, this.u = [], this.d = 1;
		}
		return e.prototype.add = function(e) {
			var t = this;
			this.ondata || k$1(5);
			try {
				this.d & 2 && k$1(4 + (this.d & 1) * 8);
				var r = strToU8(e.filename), i = r.length, a = e.comment, o = a && strToU8(a), s = o ? o.length : 0, c = i != e.filename.length || o && a.length != s, l = i + qe(e.extra) + 30;
				i > 65535 && k$1(11), s > 65535 && k$1(15);
				var u = new n$4(l);
				Ye(u, 0, e, r, c, -1, -1);
				var d = [u], f = function() {
					for (var e = 0, n = d; e < n.length; e++) {
						var r = n[e];
						t.ondata(null, r, !1);
					}
					d = [];
				}, p = this.d;
				this.d = 0;
				var m = this.u.length, h = B$4(e, {
					f: r,
					u: c,
					o,
					t: function() {
						e.terminate && e.terminate();
					},
					r: function() {
						if (f(), p) {
							var e = t.u[m + 1];
							e ? ot(e.r) : t.d = 1;
						}
						p = 1;
					}
				}), g = 0;
				e.ondata = function(r, i, a) {
					if (r) t.ondata(r, i, a), t.terminate();
					else if (g += i.length, d.push(i), a) {
						var o = Math.max(g, e.size) > 4294967295, s = new n$4(o ? 24 : 16);
						Z$2(s, 0, 134695760), Z$2(s, 4, e.crc), me$1(s, 8, g), me$1(s, o ? 16 : 12, e.size), d.push(s), h.c = g, h.b = l + g + s.length, h.crc = e.crc, h.size = e.size, p && h.r(), p = 1;
					} else p && f();
				}, this.u.push(h);
			} catch (e) {
				this.ondata(e, null, null);
			}
		}, e.prototype.end = function() {
			var e = this;
			this.d & 2 ? this.ondata(k$1(4 + (this.d & 1) * 8, 0, 1), null, null) : (this.d ? this.e() : this.u.push({
				r: function() {
					e.d & 1 && (e.u.splice(-1, 1), e.e());
				},
				t: function() {}
			}), this.d = 3);
		}, e.prototype.e = function() {
			for (var e = 0, t = 0, r = 0, i = 0, a = 0, o = this.u; a < o.length; a++) {
				var s = o[a];
				r += 46 + s.f.length + qe(s.extra) + Je(s.size, s.c, i) + (s.o ? s.o.length : 0), i += s.b;
			}
			for (var c = new n$4(r + Xe(this.u.length, i)), l = 0, u = this.u; l < u.length; l++) {
				var s = u[l];
				e = Ye(c, e, s, s.f, s.u, s.c, t, s.o), t += s.b;
			}
			Ze(c, e, i, this.u.length, r, t), this.ondata(null, c, !0), this.d = 2;
		}, e.prototype.terminate = function() {
			for (var e = 0, t = this.u; e < t.length; e++) t[e].t();
			this.d = 2;
		}, e;
	})();
	var nt = function() {
		function e() {}
		return e.prototype.push = function(e, t) {
			this.ondata(null, e, t);
		}, e.compression = 0, e;
	}();
	(function() {
		function e() {
			var e = this;
			this.i = new $$2(function(t, n) {
				e.ondata(null, t, n);
			});
		}
		return e.prototype.push = function(e, t) {
			try {
				this.i.push(e, t);
			} catch (e) {
				this.ondata(e, null, null);
			}
		}, e.compression = 8, e;
	})();
	(function() {
		function e(e, t) {
			var n = this;
			t < 32e4 ? this.i = new $$2(function(e, t) {
				n.ondata(null, e, t);
			}) : (this.i = new Ce(function(e, t, r) {
				n.ondata(e, t, r);
			}), this.terminate = this.i.terminate);
		}
		return e.prototype.push = function(e, t) {
			this.i.terminate && (e = D$4(e, 0));
			try {
				this.i.push(e, t);
			} catch (e) {
				this.ondata(e, null, null);
			}
		}, e.compression = 8, e;
	})();
	(function() {
		function e(e) {
			this.onfile = e, this.k = [[]], this.o = { 0: nt }, this.c = 0, this.p = F$1;
		}
		return e.prototype.push = function(e, t) {
			var r = this;
			for (this.onfile || k$1(5), this.p || k$1(4);;) if (this.c > 0) {
				var i = Math.min(this.c, e.length), a = e.subarray(0, i);
				if (this.c -= i, this.d ? this.d.push(a, !this.c) : this.k[0].push(a), e = e.subarray(i), !e.length) break;
			} else {
				var o = 0, s = 0, c = void 0, l = void 0;
				this.p.length ? e.length ? (l = new n$4(this.p.length + e.length), l.set(this.p), l.set(e, this.p.length)) : l = this.p : l = e;
				for (var u = l.length, d = this.c, f = d && this.d, p = function() {
					var e = X$2(l, s);
					if (e == 67324752) {
						o = 1, c = s, m.d = null, m.c = 0;
						var t = Y$2(l, s + 6), n = Y$2(l, s + 8), i = t & 2048, a = t & 8, f = Y$2(l, s + 26), p = Y$2(l, s + 28);
						if (u > s + 30 + f + p) {
							var h = [];
							m.k[1] = m.k[0], m.k[0] = h, o = 2;
							var g = We(X$2(l, s + 10)), _ = X$2(l, s + 18), v = X$2(l, s + 22), y = Ue(l.subarray(s + 30, s += 30 + f), i, m.filenameDecoder), b = Ke(l, s, p, _, v, 0), x = b[0], S = b[1], C = b[3];
							a && (x = -1 - C), s += p, m.c = x;
							var w, T = {
								name: y,
								compression: n,
								mtime: g,
								start: function() {
									if (T.ondata || k$1(5), !x) T.ondata(null, F$1, !0);
									else {
										var e = r.o[n];
										e || T.ondata(k$1(14, `unknown compression type ` + n, 1), null, null), w = x < 0 ? new e(y) : new e(y, x, S), w.ondata = function(e, t, n) {
											T.ondata(e, t, n);
										};
										for (var t = 0, i = h; t < i.length; t++) {
											var a = i[t];
											w.push(a, !1);
										}
										r.k[0] == h && r.c ? r.d = w : w.push(F$1, !0);
									}
								},
								terminate: function() {
									w && w.terminate && w.terminate();
								}
							};
							x >= 0 && (T.size = x, T.originalSize = S), m.onfile(T);
						}
						return `break`;
					}
					if (d) {
						if (e == 134695760) return c = s += 12 + (d == -2 && 8), o = 3, m.c = 0, `break`;
						if (e == 33639248) return c = s, o = 3, m.c = 0, `break`;
					}
				}, m = this; s < u - 4 && p() !== `break`; ++s);
				if (this.p = F$1, d < 0) {
					var h = o ? l.subarray(0, c - 12 - (d == -2 && 8) - (X$2(l, c - 16) == 134695760 && 4)) : l.subarray(0, s);
					f ? f.push(h, !!o) : this.k[+(o == 2)].push(h);
				}
				if (e = l.subarray(s), o < 2) {
					this.p = e;
					break;
				}
			}
			t && (this.c && k$1(13), this.p = null);
		}, e.prototype.register = function(e) {
			this.o[e.compression] = e;
		}, e;
	})();
	var ot = typeof queueMicrotask == `function` ? queueMicrotask : typeof setTimeout == `function` ? setTimeout : function(e) {
		e();
	};
	function unzipSync(e, t) {
		for (var r = Object.create(null), i = e.length, a = i - 22; X$2(e, a) != 101010256; --a) (a < 0 || i - a > 65558) && k$1(13);
		var o = Y$2(e, a + 8), s = X$2(e, a + 16);
		if (X$2(e, a - 20) == 117853008) {
			var c = pe$1(e, a - 12);
			X$2(e, c) == 101075792 && (o = X$2(e, c + 32), s = pe$1(e, c + 48));
		}
		if (!o) return r;
		for (var l = t && t.filter, u = t && t.filenameDecoder, d = 0; d < o; ++d) {
			var f = Ge(e, s, u), p = f[0], m = f[1], h = f[2], g = f[3], _ = f[4], v = f[5], y = f[6], b = f[7], x = He(e, b);
			s = v, (s > i || x + h > i || p == 8 && g > h * 1032) && k$1(13), (!l || l({
				name: _,
				compression: p,
				mtime: m,
				attrs: y,
				size: h,
				originalSize: g
			})) && (p ? p == 8 ? r[_] = inflateSync(e.subarray(x, x + h), { out: new n$4(g) }) : k$1(14, `unknown compression type ` + p) : r[_] = D$4(e, x, x + h));
		}
		return r;
	}
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/EXRLoader.js
	var u$2 = class extends Wd {
		constructor(e) {
			super(e), this.type = et$1, this.outputFormat = ct, this.part = 0;
		}
		parse(e) {
			let u = 65536, d = 8192, f = 65537, p = 16384, m = 16383, h = 65535, g = 2.7182818 ** 2.2, _ = null, v = null;
			function y(e, t) {
				let n = 0;
				for (let r = 0; r < u; ++r) (r == 0 || e[r >> 3] & 1 << (r & 7)) && (t[n++] = r);
				let r = n - 1;
				for (; n < u;) t[n++] = 0;
				return r;
			}
			function b(e) {
				for (let t = 0; t < p; t++) e[t] = {}, e[t].len = 0, e[t].lit = 0, e[t].p = null;
			}
			let x = {
				l: 0,
				c: 0,
				lc: 0
			};
			function S(e, t, n, r, i) {
				for (; n < e;) t = t << 8 | Ce(r, i), n += 8;
				n -= e, x.l = t >> n & (1 << e) - 1, x.c = t, x.lc = n;
			}
			let C = Array(59);
			function ee(e) {
				for (let e = 0; e <= 58; ++e) C[e] = 0;
				for (let t = 0; t < f; ++t) C[e[t]] += 1;
				let t = 0;
				for (let e = 58; e > 0; --e) {
					let n = t + C[e] >> 1;
					C[e] = t, t = n;
				}
				for (let t = 0; t < f; ++t) {
					let n = e[t];
					n > 0 && (e[t] = n | C[n]++ << 6);
				}
			}
			function te(e, t, n, r, i, a) {
				let o = t, s = 0, c = 0;
				for (; r <= i; r++) {
					if (o.value - t.value > n) return !1;
					S(6, s, c, e, o);
					let l = x.l;
					if (s = x.c, c = x.lc, a[r] = l, l == 63) {
						if (o.value - t.value > n) throw Error(`THREE.EXRLoader: Something wrong with hufUnpackEncTable`);
						S(8, s, c, e, o);
						let l = x.l + 6;
						if (s = x.c, c = x.lc, r + l > i + 1) throw Error(`THREE.EXRLoader: Something wrong with hufUnpackEncTable`);
						for (; l--;) a[r++] = 0;
						r--;
					} else if (l >= 59) {
						let e = l - 59 + 2;
						if (r + e > i + 1) throw Error(`THREE.EXRLoader: Something wrong with hufUnpackEncTable`);
						for (; e--;) a[r++] = 0;
						r--;
					}
				}
				ee(a);
			}
			function ne(e) {
				return e & 63;
			}
			function re(e) {
				return e >> 6;
			}
			function ie(e, t, n, r) {
				for (; t <= n; t++) {
					let n = re(e[t]), i = ne(e[t]);
					if (n >> i) throw Error(`THREE.EXRLoader: Invalid table entry`);
					if (i > 14) {
						let e = r[n >> i - 14];
						if (e.len) throw Error(`THREE.EXRLoader: Invalid table entry`);
						if (e.lit++, e.p) {
							let t = e.p;
							e.p = Array(e.lit);
							for (let n = 0; n < e.lit - 1; ++n) e.p[n] = t[n];
						} else e.p = [,];
						e.p[e.lit - 1] = t;
					} else if (i) {
						let e = 0;
						for (let a = 1 << 14 - i; a > 0; a--) {
							let a = r[(n << 14 - i) + e];
							if (a.len || a.p) throw Error(`THREE.EXRLoader: Invalid table entry`);
							a.len = i, a.lit = t, e++;
						}
					}
				}
				return !0;
			}
			let w = {
				c: 0,
				lc: 0
			};
			function T(e, t, n, r) {
				e = e << 8 | Ce(n, r), t += 8, w.c = e, w.lc = t;
			}
			let E = {
				c: 0,
				lc: 0
			};
			function D(e, t, n, r, i, a, o, s, c) {
				if (e == t) {
					r < 8 && (T(n, r, i, a), n = w.c, r = w.lc), r -= 8;
					let e = n >> r;
					if (e = new Uint8Array([e])[0], s.value + e > c) return !1;
					let t = o[s.value - 1];
					for (; e-- > 0;) o[s.value++] = t;
				} else if (s.value < c) o[s.value++] = e;
				else return !1;
				E.c = n, E.lc = r;
			}
			function O(e) {
				return e & 65535;
			}
			function ae(e) {
				let t = O(e);
				return t > 32767 ? t - 65536 : t;
			}
			let k = {
				a: 0,
				b: 0
			};
			function A(e, t) {
				let n = ae(e), r = ae(t), i = n + (r & 1) + (r >> 1), a = i, o = i - r;
				k.a = a, k.b = o;
			}
			function j(e, t) {
				let n = O(e), r = O(t), i = n - (r >> 1) & h, a = r + i - 32768 & h;
				k.a = a, k.b = i;
			}
			function oe(e, t, n, r, i, a, o) {
				let s = o < 16384, c = n > i ? i : n, l = 1, u, d;
				for (; l <= c;) l <<= 1;
				for (l >>= 1, u = l, l >>= 1; l >= 1;) {
					d = 0;
					let o = d + a * (i - u), c = a * l, f = a * u, p = r * l, m = r * u, h, g, _, v;
					for (; d <= o; d += f) {
						let i = d, a = d + r * (n - u);
						for (; i <= a; i += m) {
							let n = i + p, r = i + c, a = r + p;
							s ? (A(e[i + t], e[r + t]), h = k.a, _ = k.b, A(e[n + t], e[a + t]), g = k.a, v = k.b, A(h, g), e[i + t] = k.a, e[n + t] = k.b, A(_, v), e[r + t] = k.a, e[a + t] = k.b) : (j(e[i + t], e[r + t]), h = k.a, _ = k.b, j(e[n + t], e[a + t]), g = k.a, v = k.b, j(h, g), e[i + t] = k.a, e[n + t] = k.b, j(_, v), e[r + t] = k.a, e[a + t] = k.b);
						}
						if (n & l) {
							let n = i + c;
							s ? A(e[i + t], e[n + t]) : j(e[i + t], e[n + t]), h = k.a, e[n + t] = k.b, e[i + t] = h;
						}
					}
					if (i & l) {
						let i = d, a = d + r * (n - u);
						for (; i <= a; i += m) {
							let n = i + p;
							s ? A(e[i + t], e[n + t]) : j(e[i + t], e[n + t]), h = k.a, e[n + t] = k.b, e[i + t] = h;
						}
					}
					u = l, l >>= 1;
				}
				return d;
			}
			function se(e, t, n, r, i, a, o, s, c) {
				let l = 0, u = 0, d = o, f = Math.trunc(r.value + (i + 7) / 8);
				for (; r.value < f;) for (T(l, u, n, r), l = w.c, u = w.lc; u >= 14;) {
					let i = t[l >> u - 14 & m];
					if (i.len) u -= i.len, D(i.lit, a, l, u, n, r, s, c, d), l = E.c, u = E.lc;
					else {
						if (!i.p) throw Error(`THREE.EXRLoader: hufDecode issues`);
						let t = 0;
						for (; t < i.lit; t++) {
							let o = ne(e[i.p[t]]);
							for (; u < o && r.value < f;) T(l, u, n, r), l = w.c, u = w.lc;
							if (u >= o && re(e[i.p[t]]) == (l >> u - o & (1 << o) - 1)) {
								u -= o, D(i.p[t], a, l, u, n, r, s, c, d), l = E.c, u = E.lc;
								break;
							}
						}
						if (t == i.lit) throw Error(`THREE.EXRLoader: hufDecode issues`);
					}
				}
				let p = 8 - i & 7;
				for (l >>= p, u -= p; u > 0;) {
					let e = t[l << 14 - u & m];
					if (e.len) u -= e.len, D(e.lit, a, l, u, n, r, s, c, d), l = E.c, u = E.lc;
					else throw Error(`THREE.EXRLoader: hufDecode issues`);
				}
				return !0;
			}
			function ce(e, t, n, r, i, a) {
				let o = { value: 0 }, s = n.value, c = W(t, n), l = W(t, n);
				n.value += 4;
				let u = W(t, n);
				if (n.value += 4, c < 0 || c >= f || l < 0 || l >= f) throw Error(`THREE.EXRLoader: Something wrong with HUF_ENCSIZE`);
				let d = Array(f), m = Array(p);
				if (b(m), te(e, n, r - (n.value - s), c, l, d), u > 8 * (r - (n.value - s))) throw Error(`THREE.EXRLoader: Something wrong with hufUncompress`);
				ie(d, c, l, m), se(d, m, e, n, u, l, a, i, o);
			}
			function le(e, t, n) {
				for (let r = 0; r < n; ++r) t[r] = e[t[r]];
			}
			function M(e) {
				for (let t = 1; t < e.length; t++) {
					let n = e[t - 1] + e[t] - 128;
					e[t] = n;
				}
			}
			function N(e, t) {
				let n = 0, r = Math.floor((e.length + 1) / 2), i = 0, a = e.length - 1;
				for (; !(i > a || (t[i++] = e[n++], i > a));) t[i++] = e[r++];
			}
			function P(e) {
				let t = e.byteLength, n = [], r = 0, i = new DataView(e);
				for (; t > 0;) {
					let e = i.getInt8(r++);
					if (e < 0) {
						let a = -e;
						t -= a + 1;
						for (let e = 0; e < a; e++) n.push(i.getUint8(r++));
					} else {
						let a = e;
						t -= 2;
						let o = i.getUint8(r++);
						for (let e = 0; e < a + 1; e++) n.push(o);
					}
				}
				return n;
			}
			function ue(e, n, r, i, a, o) {
				let s = new DataView(o.buffer), c = r[e.idx[0]].width, l = r[e.idx[0]].height, u = Math.floor(c / 8), d = Math.ceil(c / 8), f = Math.ceil(l / 8), p = c - (d - 1) * 8, m = l - (f - 1) * 8, h = { value: 0 }, g = [
					,
					,
					,
				], _ = [
					,
					,
					,
				], v = [
					,
					,
					,
				], y = [
					,
					,
					,
				], b = [
					,
					,
					,
				];
				for (let t = 0; t < 3; ++t) b[t] = n[e.idx[t]], g[t] = t < 1 ? 0 : g[t - 1] + d * f, _[t] = /* @__PURE__ */ new Float32Array(64), v[t] = /* @__PURE__ */ new Uint16Array(64), y[t] = new Uint16Array(d * 64);
				for (let t = 0; t < f; ++t) {
					let n = 8;
					t == f - 1 && (n = m);
					let o = 8;
					for (let e = 0; e < d; ++e) {
						e == d - 1 && (o = p);
						for (let e = 0; e < 3; ++e) v[e].fill(0), v[e][0] = a[g[e]++], fe(h, i, v[e]), pe(v[e], _[e]), F(_[e]);
						me(_);
						for (let t = 0; t < 3; ++t) z(_[t], y[t], e * 64);
					}
					let c = 0;
					for (let i = 0; i < 3; ++i) {
						let a = r[e.idx[i]].type;
						for (let e = 8 * t; e < 8 * t + n; ++e) {
							c = b[i][e];
							for (let t = 0; t < u; ++t) {
								let n = t * 64 + (e & 7) * 8;
								s.setUint16(c + 0 * a, y[i][n + 0], !0), s.setUint16(c + 2 * a, y[i][n + 1], !0), s.setUint16(c + 4 * a, y[i][n + 2], !0), s.setUint16(c + 6 * a, y[i][n + 3], !0), s.setUint16(c + 8 * a, y[i][n + 4], !0), s.setUint16(c + 10 * a, y[i][n + 5], !0), s.setUint16(c + 12 * a, y[i][n + 6], !0), s.setUint16(c + 14 * a, y[i][n + 7], !0), c += 16 * a;
							}
						}
						if (u != d) for (let e = 8 * t; e < 8 * t + n; ++e) {
							let t = b[i][e] + 8 * u * 2 * a, n = u * 64 + (e & 7) * 8;
							for (let e = 0; e < o; ++e) s.setUint16(t + e * 2 * a, y[i][n + e], !0);
						}
					}
				}
				let x = new Uint16Array(c);
				s = new DataView(o.buffer);
				for (let n = 0; n < 3; ++n) {
					r[e.idx[n]].decoded = !0;
					let i = r[e.idx[n]].type;
					if (r[n].type == 2) for (let e = 0; e < l; ++e) {
						let r = b[n][e];
						for (let e = 0; e < c; ++e) x[e] = s.getUint16(r + e * 2 * i, !0);
						for (let e = 0; e < c; ++e) s.setFloat32(r + e * 2 * i, hm.fromHalfFloat(x[e]), !0);
					}
				}
			}
			function de(e, t, n, r, i, a) {
				let o = new DataView(a.buffer), s = n[e], c = s.width, l = s.height, u = Math.ceil(c / 8), d = Math.ceil(l / 8), f = Math.floor(c / 8), p = c - (u - 1) * 8, m = l - (d - 1) * 8, h = { value: 0 }, g = 0, _ = /* @__PURE__ */ new Float32Array(64), v = /* @__PURE__ */ new Uint16Array(64), y = new Uint16Array(u * 64);
				for (let n = 0; n < d; ++n) {
					let a = 8;
					n == d - 1 && (a = m);
					for (let e = 0; e < u; ++e) v.fill(0), v[0] = i[g++], fe(h, r, v), pe(v, _), F(_), z(_, y, e * 64);
					for (let r = 8 * n; r < 8 * n + a; ++r) {
						let n = t[e][r];
						for (let e = 0; e < f; ++e) {
							let t = e * 64 + (r & 7) * 8;
							for (let e = 0; e < 8; ++e) o.setUint16(n + e * 2 * s.type, y[t + e], !0);
							n += 16 * s.type;
						}
						if (u != f) {
							let e = f * 64 + (r & 7) * 8;
							for (let t = 0; t < p; ++t) o.setUint16(n + t * 2 * s.type, y[e + t], !0);
						}
					}
				}
				s.decoded = !0;
			}
			function fe(e, t, n) {
				let r, i = 1;
				for (; i < 64;) r = t[e.value], r == 65280 ? i = 64 : r >> 8 == 255 ? i += r & 255 : (n[i] = r, i++), e.value++;
			}
			function pe(e, n) {
				n[0] = hm.fromHalfFloat(e[0]), n[1] = hm.fromHalfFloat(e[1]), n[2] = hm.fromHalfFloat(e[5]), n[3] = hm.fromHalfFloat(e[6]), n[4] = hm.fromHalfFloat(e[14]), n[5] = hm.fromHalfFloat(e[15]), n[6] = hm.fromHalfFloat(e[27]), n[7] = hm.fromHalfFloat(e[28]), n[8] = hm.fromHalfFloat(e[2]), n[9] = hm.fromHalfFloat(e[4]), n[10] = hm.fromHalfFloat(e[7]), n[11] = hm.fromHalfFloat(e[13]), n[12] = hm.fromHalfFloat(e[16]), n[13] = hm.fromHalfFloat(e[26]), n[14] = hm.fromHalfFloat(e[29]), n[15] = hm.fromHalfFloat(e[42]), n[16] = hm.fromHalfFloat(e[3]), n[17] = hm.fromHalfFloat(e[8]), n[18] = hm.fromHalfFloat(e[12]), n[19] = hm.fromHalfFloat(e[17]), n[20] = hm.fromHalfFloat(e[25]), n[21] = hm.fromHalfFloat(e[30]), n[22] = hm.fromHalfFloat(e[41]), n[23] = hm.fromHalfFloat(e[43]), n[24] = hm.fromHalfFloat(e[9]), n[25] = hm.fromHalfFloat(e[11]), n[26] = hm.fromHalfFloat(e[18]), n[27] = hm.fromHalfFloat(e[24]), n[28] = hm.fromHalfFloat(e[31]), n[29] = hm.fromHalfFloat(e[40]), n[30] = hm.fromHalfFloat(e[44]), n[31] = hm.fromHalfFloat(e[53]), n[32] = hm.fromHalfFloat(e[10]), n[33] = hm.fromHalfFloat(e[19]), n[34] = hm.fromHalfFloat(e[23]), n[35] = hm.fromHalfFloat(e[32]), n[36] = hm.fromHalfFloat(e[39]), n[37] = hm.fromHalfFloat(e[45]), n[38] = hm.fromHalfFloat(e[52]), n[39] = hm.fromHalfFloat(e[54]), n[40] = hm.fromHalfFloat(e[20]), n[41] = hm.fromHalfFloat(e[22]), n[42] = hm.fromHalfFloat(e[33]), n[43] = hm.fromHalfFloat(e[38]), n[44] = hm.fromHalfFloat(e[46]), n[45] = hm.fromHalfFloat(e[51]), n[46] = hm.fromHalfFloat(e[55]), n[47] = hm.fromHalfFloat(e[60]), n[48] = hm.fromHalfFloat(e[21]), n[49] = hm.fromHalfFloat(e[34]), n[50] = hm.fromHalfFloat(e[37]), n[51] = hm.fromHalfFloat(e[47]), n[52] = hm.fromHalfFloat(e[50]), n[53] = hm.fromHalfFloat(e[56]), n[54] = hm.fromHalfFloat(e[59]), n[55] = hm.fromHalfFloat(e[61]), n[56] = hm.fromHalfFloat(e[35]), n[57] = hm.fromHalfFloat(e[36]), n[58] = hm.fromHalfFloat(e[48]), n[59] = hm.fromHalfFloat(e[49]), n[60] = hm.fromHalfFloat(e[57]), n[61] = hm.fromHalfFloat(e[58]), n[62] = hm.fromHalfFloat(e[62]), n[63] = hm.fromHalfFloat(e[63]);
			}
			function F(e) {
				let t = .5 * Math.cos(3.14159 / 4), n = .5 * Math.cos(3.14159 / 16), r = .5 * Math.cos(3.14159 / 8), i = .5 * Math.cos(3 * 3.14159 / 16), a = .5 * Math.cos(15.70795 / 16), o = .5 * Math.cos(3 * 3.14159 / 8), s = .5 * Math.cos(21.99113 / 16), c = [
					,
					,
					,
					,
				], l = [
					,
					,
					,
					,
				], u = [
					,
					,
					,
					,
				], d = [
					,
					,
					,
					,
				];
				for (let f = 0; f < 8; ++f) {
					let p = f * 8;
					c[0] = r * e[p + 2], c[1] = o * e[p + 2], c[2] = r * e[p + 6], c[3] = o * e[p + 6], l[0] = n * e[p + 1] + i * e[p + 3] + a * e[p + 5] + s * e[p + 7], l[1] = i * e[p + 1] - s * e[p + 3] - n * e[p + 5] - a * e[p + 7], l[2] = a * e[p + 1] - n * e[p + 3] + s * e[p + 5] + i * e[p + 7], l[3] = s * e[p + 1] - a * e[p + 3] + i * e[p + 5] - n * e[p + 7], u[0] = t * (e[p + 0] + e[p + 4]), u[3] = t * (e[p + 0] - e[p + 4]), u[1] = c[0] + c[3], u[2] = c[1] - c[2], d[0] = u[0] + u[1], d[1] = u[3] + u[2], d[2] = u[3] - u[2], d[3] = u[0] - u[1], e[p + 0] = d[0] + l[0], e[p + 1] = d[1] + l[1], e[p + 2] = d[2] + l[2], e[p + 3] = d[3] + l[3], e[p + 4] = d[3] - l[3], e[p + 5] = d[2] - l[2], e[p + 6] = d[1] - l[1], e[p + 7] = d[0] - l[0];
				}
				for (let f = 0; f < 8; ++f) c[0] = r * e[16 + f], c[1] = o * e[16 + f], c[2] = r * e[48 + f], c[3] = o * e[48 + f], l[0] = n * e[8 + f] + i * e[24 + f] + a * e[40 + f] + s * e[56 + f], l[1] = i * e[8 + f] - s * e[24 + f] - n * e[40 + f] - a * e[56 + f], l[2] = a * e[8 + f] - n * e[24 + f] + s * e[40 + f] + i * e[56 + f], l[3] = s * e[8 + f] - a * e[24 + f] + i * e[40 + f] - n * e[56 + f], u[0] = t * (e[f] + e[32 + f]), u[3] = t * (e[f] - e[32 + f]), u[1] = c[0] + c[3], u[2] = c[1] - c[2], d[0] = u[0] + u[1], d[1] = u[3] + u[2], d[2] = u[3] - u[2], d[3] = u[0] - u[1], e[0 + f] = d[0] + l[0], e[8 + f] = d[1] + l[1], e[16 + f] = d[2] + l[2], e[24 + f] = d[3] + l[3], e[32 + f] = d[3] - l[3], e[40 + f] = d[2] - l[2], e[48 + f] = d[1] - l[1], e[56 + f] = d[0] - l[0];
			}
			function me(e) {
				for (let t = 0; t < 64; ++t) {
					let n = e[0][t], r = e[1][t], i = e[2][t];
					e[0][t] = n + 1.5747 * i, e[1][t] = n - .1873 * r - .4682 * i, e[2][t] = n + 1.8556 * r;
				}
			}
			let I = /* @__PURE__ */ new Float32Array(1), L = new Uint32Array(I.buffer);
			function R(e) {
				I[0] = e;
				let t = L[0], n = t >>> 16 & 32768, r = t & 2147483647;
				return r >= 1199570944 ? n | (r > 2139095040 ? 32256 : 31744) : r < 947912704 ? (I[0] = Math.abs(e) + .5, n | L[0] - 1056964608) : n | r + 4095 + (r >>> 13 & 1) - 939524096 >>> 13;
			}
			function z(e, n, r) {
				if (v === null) {
					v = /* @__PURE__ */ new Uint16Array(65536);
					for (let e = 1; e < 65536; ++e) {
						if ((e & 31744) == 31744) continue;
						let n = hm.fromHalfFloat(e), r = Math.abs(n), i = r <= 1 ? r ** 2.2 : g ** (r - 1);
						v[e] = R(n < 0 ? -i : i);
					}
				}
				for (let t = 0; t < 64; ++t) n[r + t] = v[R(e[t])];
			}
			function B(e) {
				return new DataView(e.array.buffer, e.offset.value, e.size);
			}
			function he(e) {
				let t = e.viewer.buffer.slice(e.offset.value, e.offset.value + e.size), n = new Uint8Array(P(t)), r = new Uint8Array(n.length);
				return M(n), N(n, r), new DataView(r.buffer);
			}
			function V(e) {
				let n = unzlibSync(e.array.slice(e.offset.value, e.offset.value + e.size)), r = new Uint8Array(n.length);
				return M(n), N(n, r), new DataView(r.buffer);
			}
			function ge(e) {
				let t = e.viewer, n = { value: e.offset.value }, r = new Uint16Array(e.columns * e.lines * (e.inputChannels.length * e.type)), i = new Uint8Array(d), a = 0, o = Array(e.inputChannels.length);
				for (let t = 0, n = e.inputChannels.length; t < n; t++) o[t] = {}, o[t].start = a, o[t].end = o[t].start, o[t].nx = e.columns, o[t].ny = e.lines, o[t].size = e.type, a += o[t].nx * o[t].ny * o[t].size;
				let s = J(t, n), c = J(t, n);
				if (c >= d) throw Error(`THREE.EXRLoader: Something is wrong with PIZ_COMPRESSION BITMAP_SIZE`);
				if (s <= c) for (let e = 0; e < c - s + 1; e++) i[e + s] = G(t, n);
				let l = new Uint16Array(u), f = y(i, l), p = W(t, n);
				ce(e.array, t, n, p, r, a);
				for (let t = 0; t < e.inputChannels.length; ++t) {
					let e = o[t];
					for (let n = 0; n < o[t].size; ++n) oe(r, e.start + n, e.nx, e.size, e.ny, e.nx * e.size, f);
				}
				le(l, r, a);
				let m = 0, h = new Uint8Array(r.buffer.byteLength);
				for (let t = 0; t < e.lines; t++) for (let t = 0; t < e.inputChannels.length; t++) {
					let e = o[t], n = e.nx * e.size, i = new Uint8Array(r.buffer, e.end * 2, n * 2);
					h.set(i, m), m += n * 2, e.end += n;
				}
				return new DataView(h.buffer);
			}
			function _e(e) {
				let n = unzlibSync(e.array.slice(e.offset.value, e.offset.value + e.size)), r = e.inputChannels.length * e.lines * e.columns * e.totalBytes, i = new ArrayBuffer(r), a = new DataView(i), o = 0, s = 0, c = [
					,
					,
					,
					,
				];
				for (let t = 0; t < e.lines; t++) for (let t = 0; t < e.inputChannels.length; t++) {
					let r = 0;
					switch (e.inputChannels[t].pixelType) {
						case 1:
							c[0] = o, c[1] = c[0] + e.columns, o = c[1] + e.columns;
							for (let t = 0; t < e.columns; ++t) {
								let e = n[c[0]++] << 8 | n[c[1]++];
								r += e, a.setUint16(s, r, !0), s += 2;
							}
							break;
						case 2:
							c[0] = o, c[1] = c[0] + e.columns, c[2] = c[1] + e.columns, o = c[2] + e.columns;
							for (let t = 0; t < e.columns; ++t) {
								let e = n[c[0]++] << 24 | n[c[1]++] << 16 | n[c[2]++] << 8;
								r += e, a.setUint32(s, r, !0), s += 4;
							}
					}
				}
				return a;
			}
			function ve(e) {
				let n = e.array, r = e.offset.value, i = e.columns, a = e.lines, o = e.inputChannels, s = e.totalBytes, c = Q.compression === `B44A_COMPRESSION`, l = new Uint8Array(a * i * s), u = /* @__PURE__ */ new Uint16Array(16), d = 0;
				for (let e = 0; e < o.length; e++) {
					let f = o[e], p = f.pixelType * 2, m = Math.ceil(i / f.xSampling), h = Math.ceil(a / f.ySampling), g = f.xSampling === 1 && f.ySampling === 1;
					if (f.pixelType !== 1) {
						for (let e = 0; e < h; e++) if (g) {
							let t = e * i * s + d * i;
							for (let e = 0; e < m * p; e++) l[t + e] = n[r++];
						} else r += m * p;
						d += p;
						continue;
					}
					let v = Math.ceil(m / 4), y = Math.ceil(h / 4);
					for (let e = 0; e < y; e++) for (let o = 0; o < v; o++) {
						if (c && n[r + 2] >= 52) {
							let e = n[r] << 8 | n[r + 1], t = e & 32768 ? e & 32767 : ~e & 65535;
							u.fill(t), r += 3;
						} else {
							let e = n[r] << 8 | n[r + 1], t = n[r + 2] >> 2, i = 32 << t, a = e + ((n[r + 2] << 4 | n[r + 3] >> 4) & 63) * (1 << t) - i & 65535, o = a + ((n[r + 3] << 2 | n[r + 4] >> 6) & 63) * (1 << t) - i & 65535, s = o + (n[r + 4] & 63) * (1 << t) - i & 65535, c = e + (n[r + 5] >> 2 & 63) * (1 << t) - i & 65535, l = a + ((n[r + 5] << 4 | n[r + 6] >> 4) & 63) * (1 << t) - i & 65535, d = o + ((n[r + 6] << 2 | n[r + 7] >> 6) & 63) * (1 << t) - i & 65535, f = s + (n[r + 7] & 63) * (1 << t) - i & 65535, p = c + (n[r + 8] >> 2 & 63) * (1 << t) - i & 65535, m = l + ((n[r + 8] << 4 | n[r + 9] >> 4) & 63) * (1 << t) - i & 65535, h = d + ((n[r + 9] << 2 | n[r + 10] >> 6) & 63) * (1 << t) - i & 65535, g = f + (n[r + 10] & 63) * (1 << t) - i & 65535, _ = [
								e,
								c,
								p,
								p + (n[r + 11] >> 2 & 63) * (1 << t) - i & 65535,
								a,
								l,
								m,
								m + ((n[r + 11] << 4 | n[r + 12] >> 4) & 63) * (1 << t) - i & 65535,
								o,
								d,
								h,
								h + ((n[r + 12] << 2 | n[r + 13] >> 6) & 63) * (1 << t) - i & 65535,
								s,
								f,
								g,
								g + (n[r + 13] & 63) * (1 << t) - i & 65535
							];
							for (let e = 0; e < 16; e++) u[e] = _[e] & 32768 ? _[e] & 32767 : ~_[e] & 65535;
							r += 14;
						}
						if (f.pLinear) {
							if (_ === null) {
								_ = /* @__PURE__ */ new Uint16Array(65536);
								for (let e = 0; e < 65536; e++) if ((e & 31744) == 31744 || e > 32768) _[e] = 0;
								else {
									let n = hm.fromHalfFloat(e);
									_[e] = n <= 0 ? 0 : hm.toHalfFloat(8 * Math.log(n));
								}
							}
							for (let e = 0; e < 16; e++) u[e] = _[u[e]];
						}
						for (let t = 0; t < 4; t++) {
							let n = e * 4 + t;
							if (!(n >= h)) for (let e = 0; e < 4; e++) {
								let r = o * 4 + e;
								if (r >= m) continue;
								let c = u[t * 4 + e];
								for (let e = 0; e < f.ySampling; e++) {
									let t = n * f.ySampling + e;
									if (!(t >= a)) for (let e = 0; e < f.xSampling; e++) {
										let n = r * f.xSampling + e;
										if (n >= i) continue;
										let a = t * i * s + d * i + n * 2;
										l[a] = c & 255, l[a + 1] = c >> 8 & 255;
									}
								}
							}
						}
					}
					d += 2;
				}
				return new DataView(l.buffer);
			}
			function ye(e) {
				let t = e.viewer, n = { value: e.offset.value }, r = new Uint8Array(e.columns * e.lines * (e.inputChannels.length * e.type * 2)), i = {
					version: K(t, n),
					unknownUncompressedSize: K(t, n),
					unknownCompressedSize: K(t, n),
					acCompressedSize: K(t, n),
					dcCompressedSize: K(t, n),
					rleCompressedSize: K(t, n),
					rleUncompressedSize: K(t, n),
					rleRawSize: K(t, n),
					totalAcUncompressedCount: K(t, n),
					totalDcUncompressedCount: K(t, n),
					acCompression: K(t, n)
				};
				if (i.version < 2) throw Error(`THREE.EXRLoader: ` + Q.compression + ` version ` + i.version + ` is unsupported`);
				let a = [], o = J(t, n) - 2;
				for (; o > 0;) {
					let e = H(t.buffer, n), r = G(t, n), i = r >> 2 & 3, s = (r >> 4) - 1, c = new Int8Array([s])[0], l = G(t, n);
					a.push({
						name: e,
						index: c,
						type: l,
						compression: i
					}), o -= e.length + 3;
				}
				let s = Q.channels, c = Array(e.inputChannels.length);
				for (let t = 0; t < e.inputChannels.length; ++t) {
					let n = c[t] = {}, r = s[t];
					n.name = r.name, n.compression = 0, n.decoded = !1, n.type = r.pixelType, n.pLinear = r.pLinear, n.width = e.columns, n.height = e.lines;
				}
				let u = { idx: [
					,
					,
					,
				] };
				for (let t = 0; t < e.inputChannels.length; ++t) {
					let e = c[t], n = e.name.lastIndexOf(`.`), r = n >= 0 ? e.name.substring(n + 1) : e.name;
					for (let n = 0; n < a.length; ++n) {
						let i = a[n];
						r === i.name && e.type === i.type && (e.compression = i.compression, i.index >= 0 && (u.idx[i.index] = t), e.offset = t);
					}
				}
				let d, f, p;
				if (i.acCompressedSize > 0) switch (i.acCompression) {
					case 0:
						d = new Uint16Array(i.totalAcUncompressedCount), ce(e.array, t, n, i.acCompressedSize, d, i.totalAcUncompressedCount);
						break;
					case 1:
						let a = unzlibSync(e.array.slice(n.value, n.value + i.totalAcUncompressedCount));
						d = new Uint16Array(a.buffer), n.value += i.totalAcUncompressedCount;
				}
				if (i.dcCompressedSize > 0) {
					let t = {
						array: e.array,
						offset: n,
						size: i.dcCompressedSize
					};
					f = new Uint16Array(V(t).buffer), n.value += i.dcCompressedSize;
				}
				if (i.rleRawSize > 0) p = P(unzlibSync(e.array.slice(n.value, n.value + i.rleCompressedSize)).buffer), n.value += i.rleCompressedSize;
				let m = 0, h = Array(c.length);
				for (let e = 0; e < h.length; ++e) h[e] = [];
				for (let t = 0; t < e.lines; ++t) for (let t = 0; t < c.length; ++t) h[t].push(m), m += c[t].width * e.type * 2;
				u.idx[0] !== void 0 && c[u.idx[0]] && ue(u, h, c, d, f, r);
				for (let t = 0; t < c.length; ++t) {
					let n = c[t];
					if (!n.decoded) switch (n.compression) {
						case 2:
							let i = 0, a = 0;
							for (let o = 0; o < e.lines; ++o) {
								let e = h[t][i];
								for (let t = 0; t < n.width; ++t) {
									for (let t = 0; t < 2 * n.type; ++t) r[e++] = p[a + t * n.width * n.height];
									a++;
								}
								i++;
							}
							break;
						case 1:
							de(t, h, c, d, f, r);
							break;
						default: throw Error(`THREE.EXRLoader: unsupported channel compression`);
					}
				}
				return new DataView(r.buffer);
			}
			function H(e, t) {
				let n = new Uint8Array(e), r = 0;
				for (; n[t.value + r] != 0;) r += 1;
				let i = new TextDecoder().decode(n.slice(t.value, t.value + r));
				return t.value = t.value + r + 1, i;
			}
			function be(e, t, n) {
				let r = new TextDecoder().decode(new Uint8Array(e).slice(t.value, t.value + n));
				return t.value += n, r;
			}
			function xe(e, t) {
				return [U(e, t), W(e, t)];
			}
			function Se(e, t) {
				return [W(e, t), W(e, t)];
			}
			function U(e, t) {
				let n = e.getInt32(t.value, !0);
				return t.value += 4, n;
			}
			function W(e, t) {
				let n = e.getUint32(t.value, !0);
				return t.value += 4, n;
			}
			function Ce(e, t) {
				let n = e[t.value];
				return t.value += 1, n;
			}
			function G(e, t) {
				let n = e.getUint8(t.value);
				return t.value += 1, n;
			}
			let K = function(e, t) {
				let n = Number(e.getBigInt64(t.value, !0));
				return t.value += 8, n;
			};
			function q(e, t) {
				let n = e.getFloat32(t.value, !0);
				return t.value += 4, n;
			}
			function we(e, n) {
				return hm.toHalfFloat(q(e, n));
			}
			function J(e, t) {
				let n = e.getUint16(t.value, !0);
				return t.value += 2, n;
			}
			function Te(e, n) {
				return hm.fromHalfFloat(J(e, n));
			}
			function Ee(e, t, n, r) {
				let i = n.value, a = [];
				for (; n.value < i + r - 1;) {
					let r = H(t, n), i = U(e, n), o = G(e, n);
					n.value += 3;
					let s = U(e, n), c = U(e, n);
					a.push({
						name: r,
						pixelType: i,
						pLinear: o,
						xSampling: s,
						ySampling: c
					});
				}
				return n.value += 1, a;
			}
			function De(e, t) {
				return {
					redX: q(e, t),
					redY: q(e, t),
					greenX: q(e, t),
					greenY: q(e, t),
					blueX: q(e, t),
					blueY: q(e, t),
					whiteX: q(e, t),
					whiteY: q(e, t)
				};
			}
			function Oe(e, t) {
				return [
					`NO_COMPRESSION`,
					`RLE_COMPRESSION`,
					`ZIPS_COMPRESSION`,
					`ZIP_COMPRESSION`,
					`PIZ_COMPRESSION`,
					`PXR24_COMPRESSION`,
					`B44_COMPRESSION`,
					`B44A_COMPRESSION`,
					`DWAA_COMPRESSION`,
					`DWAB_COMPRESSION`
				][G(e, t)];
			}
			function ke(e, t) {
				return {
					xMin: U(e, t),
					yMin: U(e, t),
					xMax: U(e, t),
					yMax: U(e, t)
				};
			}
			function Ae(e, t) {
				return [
					`INCREASING_Y`,
					`DECREASING_Y`,
					`RANDOM_Y`
				][G(e, t)];
			}
			function je(e, t) {
				return [`ENVMAP_LATLONG`, `ENVMAP_CUBE`][G(e, t)];
			}
			function Me(e, t) {
				let n = [
					`ONE_LEVEL`,
					`MIPMAP_LEVELS`,
					`RIPMAP_LEVELS`
				], r = [`ROUND_DOWN`, `ROUND_UP`], i = W(e, t), a = W(e, t), o = G(e, t);
				return {
					xSize: i,
					ySize: a,
					levelMode: n[o & 15],
					roundingMode: r[o >> 4]
				};
			}
			function Ne(e, t) {
				return [q(e, t), q(e, t)];
			}
			function Pe(e, t) {
				return [
					q(e, t),
					q(e, t),
					q(e, t)
				];
			}
			function Fe(e, t, n, r, i) {
				if (r === `string` || r === `stringvector` || r === `iccProfile`) return be(t, n, i);
				if (r === `chlist`) return Ee(e, t, n, i);
				if (r === `chromaticities`) return De(e, n);
				if (r === `compression`) return Oe(e, n);
				if (r === `box2i`) return ke(e, n);
				if (r === `envmap`) return je(e, n);
				if (r === `tiledesc`) return Me(e, n);
				if (r === `lineOrder`) return Ae(e, n);
				if (r === `float`) return q(e, n);
				if (r === `v2f`) return Ne(e, n);
				if (r === `v3f`) return Pe(e, n);
				if (r === `int`) return U(e, n);
				if (r === `rational`) return xe(e, n);
				if (r === `timecode`) return Se(e, n);
				if (r === `preview` || r === `deepImageState` || r === `idmanifest`) return n.value += i, `skipped`;
				n.value += i;
			}
			function Ie(e, t) {
				let n = Math.log2(e);
				return t == `ROUND_DOWN` ? Math.floor(n) : Math.ceil(n);
			}
			function Le(e, t, n) {
				let r = 0;
				switch (e.levelMode) {
					case `ONE_LEVEL`:
						r = 1;
						break;
					case `MIPMAP_LEVELS`:
						r = Ie(Math.max(t, n), e.roundingMode) + 1;
						break;
					case `RIPMAP_LEVELS`: throw Error(`THREE.EXRLoader: RIPMAP_LEVELS tiles currently unsupported.`);
				}
				return r;
			}
			function Re(e, t, n, r) {
				let i = Array(e);
				for (let a = 0; a < e; a++) {
					let e = 1 << a, o = t / e | 0;
					r == `ROUND_UP` && o * e < t && (o += 1), i[a] = (Math.max(o, 1) + n - 1) / n | 0;
				}
				return i;
			}
			function ze() {
				let e = this, t = e.offset, n = { value: 0 };
				for (let r = 0; r < e.tileCount; r++) {
					let r = U(e.viewer, t), i = U(e.viewer, t);
					t.value += 8, e.size = W(e.viewer, t);
					let a = r * e.blockWidth, o = i * e.blockHeight;
					e.columns = a + e.blockWidth > e.width ? e.width - a : e.blockWidth, e.lines = o + e.blockHeight > e.height ? e.height - o : e.blockHeight;
					let s = e.columns * e.totalBytes, c = e.size < e.lines * s ? e.uncompress(e) : B(e);
					t.value += e.size;
					for (let t = 0; t < e.lines; t++) {
						let r = t * e.columns * e.totalBytes;
						for (let i = 0; i < e.inputChannels.length; i++) {
							let s = Q.channels[i].name, l = e.channelByteOffsets[s] * e.columns, u = e.decodeChannels[s];
							if (u === void 0) continue;
							n.value = r + l;
							let d = (e.height - (1 + o + t)) * e.outLineWidth;
							for (let t = 0; t < e.columns; t++) {
								let r = d + (t + a) * e.outputChannels + u;
								e.byteArray[r] = e.getter(c, n);
							}
						}
					}
				}
			}
			function Be() {
				let e = this, t = e.offset, n = { value: 0 };
				for (let r = 0; r < e.height / e.blockHeight; r++) {
					let r = U(e.viewer, t) - Q.dataWindow.yMin;
					e.size = W(e.viewer, t), e.lines = r + e.blockHeight > e.height ? e.height - r : e.blockHeight;
					let i = e.columns * e.totalBytes, a = e.size < e.lines * i ? e.uncompress(e) : B(e);
					t.value += e.size;
					for (let t = 0; t < e.lines; t++) {
						let o = r + t, s = t * i, c = (e.height - 1 - o) * e.outLineWidth;
						for (let t = 0; t < e.inputChannels.length; t++) {
							let r = Q.channels[t].name, i = e.channelByteOffsets[r] * e.columns, o = e.decodeChannels[r];
							if (o !== void 0) {
								n.value = s + i;
								for (let t = 0; t < e.columns; t++) {
									let r = c + t * e.outputChannels + o;
									e.byteArray[r] = e.getter(a, n);
								}
							}
						}
					}
				}
			}
			function Ve() {
				let e = this, t = e.chunkOffsets, n = { value: 0 };
				for (let r = 0; r < t.length; r++) {
					let i = { value: t[r] };
					i.value += 4;
					let a = U(e.viewer, i) - Q.dataWindow.yMin;
					e.size = W(e.viewer, i), e.lines = a + e.blockHeight > e.height ? e.height - a : e.blockHeight;
					let o = e.columns * e.totalBytes, s = e.size < e.lines * o, c = e.offset;
					e.offset = i;
					let l = s ? e.uncompress(e) : B(e);
					e.offset = c;
					for (let t = 0; t < e.lines; t++) {
						let r = a + t, i = t * o, s = (e.height - 1 - r) * e.outLineWidth;
						for (let t = 0; t < e.inputChannels.length; t++) {
							let r = Q.channels[t].name, a = e.channelByteOffsets[r] * e.columns, o = e.decodeChannels[r];
							if (o !== void 0) {
								n.value = i + a;
								for (let t = 0; t < e.columns; t++) {
									let r = s + t * e.outputChannels + o;
									e.byteArray[r] = e.getter(l, n);
								}
							}
						}
					}
				}
			}
			function He(e, t, n, r) {
				if (n === 0) return null;
				let i = e.slice(t, t + n);
				switch (r) {
					case `NO_COMPRESSION`: return new DataView(i.buffer, i.byteOffset, i.byteLength);
					case `RLE_COMPRESSION`: {
						let e = new Uint8Array(P(i.buffer.slice(i.byteOffset, i.byteOffset + i.byteLength))), t = new Uint8Array(e.length);
						return M(e), N(e, t), new DataView(t.buffer);
					}
					case `ZIPS_COMPRESSION`: {
						let e = unzlibSync(i), t = new Uint8Array(e.length);
						return M(e), N(e, t), new DataView(t.buffer);
					}
					default: throw Error(`THREE.EXRLoader: ` + r + ` is unsupported for deep data`);
				}
			}
			function Ue() {
				let e = this, n = e.chunkOffsets, r = e.width, i = e.height, a = e.deepChannels, o = Q.compression, s = e.multiPart, c = e.decodeChannels, l = e.outputChannels, u = e.byteArray instanceof Uint16Array, d = -1;
				for (let e = 0; e < a.length; e++) if (a[e].name === `A`) {
					d = e;
					break;
				}
				for (let f = 0; f < n.length; f++) {
					let p = { value: n[f] };
					s && (p.value += 4);
					let m = U(e.viewer, p) - Q.dataWindow.yMin, h = K(e.viewer, p), g = K(e.viewer, p);
					K(e.viewer, p);
					let _ = He(e.array, p.value, h, o);
					if (p.value += h, _ === null) continue;
					let v = new Uint32Array(r);
					for (let e = 0; e < r; e++) v[e] = _.getUint32(e * 4, !0);
					let y = v[r - 1];
					if (y === 0) {
						p.value += g;
						continue;
					}
					let b = He(e.array, p.value, g, o), x = [], S = 0;
					for (let e = 0; e < a.length; e++) x.push(S), S += y * a[e].bytesPerSample;
					let C = (i - 1 - m) * e.outLineWidth;
					for (let n = 0; n < r; n++) {
						let r = n === 0 ? 0 : v[n - 1], i = v[n] - r;
						if (i === 0) continue;
						let o = new Float32Array(l), s = 0;
						for (let e = 0; e < i; e++) {
							let n = r + e, i = 1 - s;
							if (i <= 0) break;
							let l = 1;
							if (d >= 0) {
								let e = a[d].bytesPerSample, r = x[d] + n * e;
								l = e === 2 ? hm.fromHalfFloat(b.getUint16(r, !0)) : b.getFloat32(r, !0);
							}
							for (let e = 0; e < a.length; e++) {
								let r = a[e], s = c[r.name];
								if (s === void 0) continue;
								let l = r.bytesPerSample, u = x[e] + n * l, d = l === 2 ? hm.fromHalfFloat(b.getUint16(u, !0)) : b.getFloat32(u, !0);
								o[s] += d * i;
							}
							s += l * i;
						}
						c.A !== void 0 && (o[c.A] = s);
						let f = C + n * l;
						for (let n = 0; n < l; n++) e.byteArray[f + n] = u ? hm.toHalfFloat(o[n]) : o[n];
					}
				}
			}
			function We(e, t, n) {
				let r = {}, i = !1;
				for (;;) {
					let a = H(t, n);
					if (a === ``) break;
					i = !0;
					let o = H(t, n), s = Fe(e, t, n, o, W(e, n));
					s === void 0 ? console.warn(`THREE.EXRLoader: Skipped unknown header attribute type \'${o}\'.`) : r[a] = s;
				}
				return i ? r : null;
			}
			function Ge(e, t, n) {
				if (e.getUint32(0, !0) != 20000630) throw Error(`THREE.EXRLoader: Provided file doesn't appear to be in OpenEXR format.`);
				let r = e.getUint8(4), i = e.getUint8(5), a = {
					singleTile: !!(i & 2),
					longName: !!(i & 4),
					deepFormat: !!(i & 8),
					multiPart: !!(i & 16)
				};
				n.value = 8;
				let o = [];
				if (a.multiPart) {
					for (;;) {
						let i = We(e, t, n);
						if (i === null) break;
						i.version = r, i.spec = a, o.push(i);
					}
					if (o.length === 0) throw Error(`THREE.EXRLoader: No valid part headers found.`);
				} else {
					let i = We(e, t, n);
					i.version = r, i.spec = a, o.push(i);
				}
				return o;
			}
			function Ke(e, t, i, l, u, d) {
				let f = {
					size: 0,
					viewer: t,
					array: i,
					offset: l,
					width: e.dataWindow.xMax - e.dataWindow.xMin + 1,
					height: e.dataWindow.yMax - e.dataWindow.yMin + 1,
					inputChannels: e.channels,
					channelByteOffsets: {},
					shouldExpand: !1,
					yCbCr: !1,
					totalBytes: null,
					columns: null,
					lines: null,
					type: null,
					uncompress: null,
					getter: null,
					format: null,
					colorSpace: Cn
				};
				switch (e.compression) {
					case `NO_COMPRESSION`:
						f.blockHeight = 1, f.uncompress = B;
						break;
					case `RLE_COMPRESSION`:
						f.blockHeight = 1, f.uncompress = he;
						break;
					case `ZIPS_COMPRESSION`:
						f.blockHeight = 1, f.uncompress = V;
						break;
					case `ZIP_COMPRESSION`:
						f.blockHeight = 16, f.uncompress = V;
						break;
					case `PIZ_COMPRESSION`:
						f.blockHeight = 32, f.uncompress = ge;
						break;
					case `PXR24_COMPRESSION`:
						f.blockHeight = 16, f.uncompress = _e;
						break;
					case `B44_COMPRESSION`:
					case `B44A_COMPRESSION`:
						f.blockHeight = 32, f.uncompress = ve;
						break;
					case `DWAA_COMPRESSION`:
						f.blockHeight = 32, f.uncompress = ye;
						break;
					case `DWAB_COMPRESSION`:
						f.blockHeight = 256, f.uncompress = ye;
						break;
					default: throw Error(`THREE.EXRLoader: ` + e.compression + ` is unsupported`);
				}
				let p = {};
				for (let t of e.channels) switch (t.name) {
					case `BY`:
					case `RY`:
					case `Y`:
					case `R`:
					case `G`:
					case `B`:
					case `A`: p[t.name] = !0, f.type = t.pixelType;
				}
				let m = !1, h = !1;
				if (p.Y && p.RY && p.BY) f.outputChannels = 4, f.yCbCr = !0;
				else if (p.R && p.G && p.B) f.outputChannels = 4;
				else if (p.Y) f.outputChannels = 1;
				else throw Error(`THREE.EXRLoader: file contains unsupported data channels.`);
				switch (f.outputChannels) {
					case 4:
						d == 1023 ? (m = !p.A, f.format = ct, f.colorSpace = Cn, f.outputChannels = 4, f.decodeChannels = {
							R: 0,
							G: 1,
							B: 2,
							A: 3
						}) : d == 1030 ? (f.format = pt, f.colorSpace = Cn, f.outputChannels = 2, f.decodeChannels = {
							R: 0,
							G: 1
						}) : d == 1028 ? (f.format = dt, f.colorSpace = Cn, f.outputChannels = 1, f.decodeChannels = { R: 0 }) : h = !0;
						break;
					case 1:
						d == 1023 ? (m = !0, f.format = ct, f.colorSpace = Cn, f.outputChannels = 4, f.shouldExpand = !0, f.decodeChannels = { Y: 0 }) : d == 1030 ? (f.format = pt, f.colorSpace = Cn, f.outputChannels = 2, f.shouldExpand = !0, f.decodeChannels = { Y: 0 }) : d == 1028 ? (f.format = dt, f.colorSpace = Cn, f.outputChannels = 1, f.decodeChannels = { Y: 0 }) : h = !0;
						break;
					default: h = !0;
				}
				if (h) throw Error(`THREE.EXRLoader: invalid output format for specified file.`);
				if (f.yCbCr && (f.format = 1023, f.outputChannels = 4, f.decodeChannels = {
					Y: 0,
					RY: 1,
					BY: 2
				}, m = !0), f.type == 1) switch (u) {
					case $e$1:
						f.getter = Te;
						break;
					case et$1: f.getter = J;
				}
				else if (f.type == 2) switch (u) {
					case $e$1:
						f.getter = q;
						break;
					case et$1: f.getter = we;
				}
				else throw Error(`THREE.EXRLoader: unsupported pixelType ` + f.type + ` for ` + e.compression + `.`);
				f.columns = f.width;
				let g = f.width * f.height * f.outputChannels;
				switch (u) {
					case $e$1:
						f.byteArray = new Float32Array(g), m && f.byteArray.fill(1, 0, g);
						break;
					case et$1:
						f.byteArray = new Uint16Array(g), m && f.byteArray.fill(15360, 0, g);
						break;
					default: console.error(`THREE.EXRLoader: unsupported type: `, u);
				}
				let _ = 0;
				for (let t of e.channels) f.decodeChannels[t.name] !== void 0 && (f.channelByteOffsets[t.name] = _), _ += t.pixelType * 2;
				if (f.totalBytes = _, f.outLineWidth = f.width * f.outputChannels, e.spec.deepFormat) {
					f.deepChannels = [];
					let t = 0;
					for (let n of e.channels) {
						let e = n.pixelType === 0 ? 4 : n.pixelType * 2;
						f.deepChannels.push({
							name: n.name,
							pixelType: n.pixelType,
							bytesPerSample: e
						}), t += e;
					}
					f.deepBytesPerSample = t, f.chunkOffsets = e._chunkOffsets, f.multiPart = e.spec.multiPart, f.decode = Ue.bind(f);
				} else if (e.spec.singleTile) {
					f.blockHeight = e.tiles.ySize, f.blockWidth = e.tiles.xSize;
					let n = Le(e.tiles, f.width, f.height), r = Re(n, f.width, e.tiles.xSize, e.tiles.roundingMode), i = Re(n, f.height, e.tiles.ySize, e.tiles.roundingMode);
					f.tileCount = r[0] * i[0];
					for (let e = 0; e < n; e++) for (let n = 0; n < i[e]; n++) for (let n = 0; n < r[e]; n++) K(t, l);
					f.decode = ze.bind(f);
				} else if (e.spec.multiPart) f.blockWidth = f.width, f.chunkOffsets = e._chunkOffsets, f.decode = Ve.bind(f);
				else {
					f.blockWidth = f.width;
					let e = Math.ceil(f.height / f.blockHeight);
					for (let n = 0; n < e; n++) K(t, l);
					f.decode = Be.bind(f);
				}
				return f;
			}
			let Y = { value: 0 }, X = new DataView(e), qe = new Uint8Array(e), Z = Ge(X, e, Y), Je = Math.max(0, Math.min(this.part, Z.length - 1)), Q = Z[Je];
			if (Q.spec.multiPart || Q.spec.deepFormat) for (let e = 0; e < Z.length; e++) {
				let t = Z[e].chunkCount;
				if (e === Je) {
					Q._chunkOffsets = [];
					for (let e = 0; e < t; e++) Q._chunkOffsets.push(K(X, Y));
				} else for (let e = 0; e < t; e++) K(X, Y);
			}
			let $ = Ke(Q, X, qe, Y, this.type, this.outputFormat);
			if ($.decode(), $.shouldExpand) {
				let e = $.byteArray;
				if (this.outputFormat == 1023) for (let t = 0; t < e.length; t += 4) e[t + 2] = e[t + 1] = e[t];
				else if (this.outputFormat == 1030) for (let t = 0; t < e.length; t += 2) e[t + 1] = e[t];
			}
			if ($.yCbCr) {
				let e = $.byteArray, n = $.width * $.height;
				if (this.type === 1016) for (let r = 0; r < n; r++) {
					let n = r * 4, i = hm.fromHalfFloat(e[n]), a = hm.fromHalfFloat(e[n + 1]), o = hm.fromHalfFloat(e[n + 2]), s = (1 + a) * i, c = (1 + o) * i, l = (i - s * .2126 - c * .0722) / .7152;
					e[n] = hm.toHalfFloat(Math.max(0, s)), e[n + 1] = hm.toHalfFloat(Math.max(0, l)), e[n + 2] = hm.toHalfFloat(Math.max(0, c));
				}
				else for (let t = 0; t < n; t++) {
					let n = t * 4, r = e[n], i = e[n + 1], a = e[n + 2], o = (1 + i) * r, s = (1 + a) * r;
					e[n] = Math.max(0, o), e[n + 1] = Math.max(0, (r - o * .2126 - s * .0722) / .7152), e[n + 2] = Math.max(0, s);
				}
			}
			return {
				header: Q,
				width: $.width,
				height: $.height,
				data: $.byteArray,
				format: $.format,
				colorSpace: $.colorSpace,
				type: this.type,
				minFilter: He$1,
				magFilter: He$1,
				generateMipmaps: !1,
				flipY: !1
			};
		}
		setDataType(e) {
			return this.type = e, this;
		}
		setOutputFormat(e) {
			return this.outputFormat = e, this;
		}
		setPart(e) {
			return this.part = e, this;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/HDRLoader.js
	var o$3 = class extends Wd {
		constructor(e) {
			super(e), this.type = et$1;
		}
		parse(e) {
			let o = function(e, t) {
				switch (e) {
					case 1: throw Error(`THREE.HDRLoader: Read Error: ` + (t || ``));
					case 2: throw Error(`THREE.HDRLoader: Write Error: ` + (t || ``));
					case 3: throw Error(`THREE.HDRLoader: Bad File Format: ` + (t || ``));
					default:
					case 4: throw Error(`THREE.HDRLoader: Memory Error: ` + (t || ``));
				}
			}, s = function(e, t, n) {
				t ||= 1024;
				let r = e.pos, i = -1, a = 0, o = ``, s = String.fromCharCode.apply(null, new Uint16Array(e.subarray(r, r + 128)));
				for (; 0 > (i = s.indexOf(`
`)) && a < t && r < e.byteLength;) o += s, a += s.length, r += 128, s = String.fromCharCode.apply(null, new Uint16Array(e.subarray(r, r + 128)));
				return -1 < i && (!1 !== n && (e.pos += a + i + 1), o + s.slice(0, i));
			}, c = function(e) {
				let t = /^#\?(\S+)/, n = /^\s*GAMMA\s*=\s*(\d+(\.\d+)?)\s*$/, r = /^\s*EXPOSURE\s*=\s*(\d+(\.\d+)?)\s*$/, i = /^\s*FORMAT=(\S+)\s*$/, a = /^\s*\-Y\s+(\d+)\s+\+X\s+(\d+)\s*$/, c = {
					valid: 0,
					string: ``,
					comments: ``,
					programtype: `RGBE`,
					format: ``,
					gamma: 1,
					exposure: 1,
					width: 0,
					height: 0
				}, l, u;
				for ((e.pos >= e.byteLength || !(l = s(e))) && o(1, `no header found`), (u = l.match(t)) || o(3, `bad initial token`), c.valid |= 1, c.programtype = u[1], c.string += l + `
`; l = s(e), !1 !== l;) if (c.string += l + `
`, l.charAt(0) === `#`) c.comments += l + `
`;
				else if ((u = l.match(n)) && (c.gamma = parseFloat(u[1])), (u = l.match(r)) && (c.exposure = parseFloat(u[1])), (u = l.match(i)) && (c.valid |= 2, c.format = u[1]), (u = l.match(a)) && (c.valid |= 4, c.height = parseInt(u[1], 10), c.width = parseInt(u[2], 10)), c.valid & 2 && c.valid & 4) break;
				return c.valid & 2 || o(3, `missing format specifier`), c.valid & 4 || o(3, `missing image size specifier`), c;
			}, l = function(e, t, n) {
				let r = t;
				if (r < 8 || r > 32767 || e[0] !== 2 || e[1] !== 2 || e[2] & 128) return new Uint8Array(e);
				r !== (e[2] << 8 | e[3]) && o(3, `wrong scanline width`);
				let i = new Uint8Array(4 * t * n);
				i.length || o(4, `unable to allocate buffer space`);
				let a = 0, s = 0, c = 4 * r, l = /* @__PURE__ */ new Uint8Array(4), u = new Uint8Array(c), d = n;
				for (; d > 0 && s < e.byteLength;) {
					s + 4 > e.byteLength && o(1), l[0] = e[s++], l[1] = e[s++], l[2] = e[s++], l[3] = e[s++], (l[0] != 2 || l[1] != 2 || (l[2] << 8 | l[3]) != r) && o(3, `bad rgbe scanline format`);
					let t = 0, n;
					for (; t < c && s < e.byteLength;) {
						n = e[s++];
						let r = n > 128;
						if (r && (n -= 128), (n === 0 || t + n > c) && o(3, `bad scanline data`), r) {
							let r = e[s++];
							for (let e = 0; e < n; e++) u[t++] = r;
						} else u.set(e.subarray(s, s + n), t), t += n, s += n;
					}
					let f = r;
					for (let e = 0; e < f; e++) {
						let t = 0;
						i[a] = u[e + t], t += r, i[a + 1] = u[e + t], t += r, i[a + 2] = u[e + t], t += r, i[a + 3] = u[e + t], a += 4;
					}
					d--;
				}
				return i;
			}, u = function(e, t, n, r) {
				let i = 2 ** (e[t + 3] - 128) / 255;
				n[r + 0] = e[t + 0] * i, n[r + 1] = e[t + 1] * i, n[r + 2] = e[t + 2] * i, n[r + 3] = 1;
			}, d = function(e, n, r, i) {
				let a = 2 ** (e[n + 3] - 128) / 255;
				r[i + 0] = hm.toHalfFloat(Math.min(e[n + 0] * a, 65504)), r[i + 1] = hm.toHalfFloat(Math.min(e[n + 1] * a, 65504)), r[i + 2] = hm.toHalfFloat(Math.min(e[n + 2] * a, 65504)), r[i + 3] = hm.toHalfFloat(1);
			}, f = new Uint8Array(e);
			f.pos = 0;
			let p = c(f), m = p.width, h = p.height, g = l(f.subarray(f.pos), m, h), _, v, y;
			switch (this.type) {
				case $e$1:
					y = g.length / 4;
					let e = new Float32Array(y * 4);
					for (let t = 0; t < y; t++) u(g, t * 4, e, t * 4);
					_ = e, v = $e$1;
					break;
				case et$1:
					y = g.length / 4;
					let t = new Uint16Array(y * 4);
					for (let e = 0; e < y; e++) d(g, e * 4, t, e * 4);
					_ = t, v = et$1;
					break;
				default: throw Error(`THREE.HDRLoader: Unsupported type: ` + this.type);
			}
			return {
				width: m,
				height: h,
				data: _,
				header: p.string,
				gamma: p.gamma,
				exposure: p.exposure,
				type: v,
				colorSpace: Cn,
				minFilter: He$1,
				magFilter: He$1,
				generateMipmaps: !1,
				flipY: !0
			};
		}
		setDataType(e) {
			return this.type = e, this;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/TGALoader.js
	var n$3 = class extends Wd {
		constructor(e) {
			super(e);
		}
		parse(e) {
			function n(e) {
				switch (e.image_type) {
					case f:
					case h:
						if (e.colormap_length > 256 || e.colormap_size !== 24 || e.colormap_type !== 1) throw Error(`THREE.TGALoader: Invalid type colormap data for indexed type.`);
						break;
					case p:
					case m:
					case g:
					case _:
						if (e.colormap_type) throw Error(`THREE.TGALoader: Invalid type colormap data for colormap type.`);
						break;
					case d: throw Error(`THREE.TGALoader: No data.`);
					default: throw Error(`THREE.TGALoader: Invalid type ` + e.image_type);
				}
				if (e.width <= 0 || e.height <= 0) throw Error(`THREE.TGALoader: Invalid image size.`);
				if (e.pixel_size !== 8 && e.pixel_size !== 16 && e.pixel_size !== 24 && e.pixel_size !== 32) throw Error(`THREE.TGALoader: Invalid pixel size ` + e.pixel_size);
			}
			function r(e, t, n, r, i) {
				let a, o, s = n.pixel_size >> 3, c = n.width * n.height * s;
				if (t && (o = i.subarray(r, r += n.colormap_length * (n.colormap_size >> 3))), e) {
					a = new Uint8Array(c);
					let e, t, n, o = 0, l = new Uint8Array(s);
					for (; o < c;) if (e = i[r++], t = (e & 127) + 1, e & 128) {
						for (n = 0; n < s; ++n) l[n] = i[r++];
						for (n = 0; n < t; ++n) a.set(l, o + n * s);
						o += s * t;
					} else {
						for (t *= s, n = 0; n < t; ++n) a[o + n] = i[r++];
						o += t;
					}
				} else a = i.subarray(r, r += t ? n.width * n.height : c);
				return {
					pixel_data: a,
					palettes: o
				};
			}
			function i(e, t, n, r, i, a, o, s, c) {
				let l = c, u = E.colormap_index, d, f = 0, p, m, h = E.width;
				for (m = t; m !== r; m += n) for (p = i; p !== o; p += a, f++) d = s[f] - u, e[(p + h * m) * 4 + 3] = 255, e[(p + h * m) * 4 + 2] = l[d * 3 + 0], e[(p + h * m) * 4 + 1] = l[d * 3 + 1], e[(p + h * m) * 4 + 0] = l[d * 3 + 2];
				return e;
			}
			function a(e, t, n, r, i, a, o, s) {
				let c, l = 0, u, d, f = E.width;
				for (d = t; d !== r; d += n) for (u = i; u !== o; u += a, l += 2) c = s[l + 0] + (s[l + 1] << 8), e[(u + f * d) * 4 + 0] = (c & 31744) >> 7, e[(u + f * d) * 4 + 1] = (c & 992) >> 2, e[(u + f * d) * 4 + 2] = (c & 31) << 3, e[(u + f * d) * 4 + 3] = c & 32768 ? 0 : 255;
				return e;
			}
			function o(e, t, n, r, i, a, o, s) {
				let c = 0, l, u, d = E.width;
				for (u = t; u !== r; u += n) for (l = i; l !== o; l += a, c += 3) e[(l + d * u) * 4 + 3] = 255, e[(l + d * u) * 4 + 2] = s[c + 0], e[(l + d * u) * 4 + 1] = s[c + 1], e[(l + d * u) * 4 + 0] = s[c + 2];
				return e;
			}
			function s(e, t, n, r, i, a, o, s) {
				let c = 0, l, u, d = E.width;
				for (u = t; u !== r; u += n) for (l = i; l !== o; l += a, c += 4) e[(l + d * u) * 4 + 2] = s[c + 0], e[(l + d * u) * 4 + 1] = s[c + 1], e[(l + d * u) * 4 + 0] = s[c + 2], e[(l + d * u) * 4 + 3] = s[c + 3];
				return e;
			}
			function c(e, t, n, r, i, a, o, s) {
				let c, l = 0, u, d, f = E.width;
				for (d = t; d !== r; d += n) for (u = i; u !== o; u += a, l++) c = s[l], e[(u + f * d) * 4 + 0] = c, e[(u + f * d) * 4 + 1] = c, e[(u + f * d) * 4 + 2] = c, e[(u + f * d) * 4 + 3] = 255;
				return e;
			}
			function l(e, t, n, r, i, a, o, s) {
				let c = 0, l, u, d = E.width;
				for (u = t; u !== r; u += n) for (l = i; l !== o; l += a, c += 2) e[(l + d * u) * 4 + 0] = s[c + 0], e[(l + d * u) * 4 + 1] = s[c + 0], e[(l + d * u) * 4 + 2] = s[c + 0], e[(l + d * u) * 4 + 3] = s[c + 1];
				return e;
			}
			function u(e, t, n, r, u) {
				let d, f, p, m, h, g;
				switch ((E.flags & v) >> y) {
					default:
					case S:
						d = 0, p = 1, h = t, f = 0, m = 1, g = n;
						break;
					case b:
						d = 0, p = 1, h = t, f = n - 1, m = -1, g = -1;
						break;
					case C:
						d = t - 1, p = -1, h = -1, f = 0, m = 1, g = n;
						break;
					case x: d = t - 1, p = -1, h = -1, f = n - 1, m = -1, g = -1;
				}
				if (k) switch (E.pixel_size) {
					case 8:
						c(e, f, m, g, d, p, h, r);
						break;
					case 16:
						l(e, f, m, g, d, p, h, r);
						break;
					default: throw Error(`THREE.TGALoader: Format not supported.`);
				}
				else switch (E.pixel_size) {
					case 8:
						i(e, f, m, g, d, p, h, r, u);
						break;
					case 16:
						a(e, f, m, g, d, p, h, r);
						break;
					case 24:
						o(e, f, m, g, d, p, h, r);
						break;
					case 32:
						s(e, f, m, g, d, p, h, r);
						break;
					default: throw Error(`THREE.TGALoader: Format not supported.`);
				}
				return e;
			}
			let d = 0, f = 1, p = 2, m = 3, h = 9, g = 10, _ = 11, v = 48, y = 4, b = 0, x = 1, S = 2, C = 3;
			if (e.length < 19) throw Error(`THREE.TGALoader: Not enough data to contain header.`);
			let w = 0, T = new Uint8Array(e), E = {
				id_length: T[w++],
				colormap_type: T[w++],
				image_type: T[w++],
				colormap_index: T[w++] | T[w++] << 8,
				colormap_length: T[w++] | T[w++] << 8,
				colormap_size: T[w++],
				origin: [T[w++] | T[w++] << 8, T[w++] | T[w++] << 8],
				width: T[w++] | T[w++] << 8,
				height: T[w++] | T[w++] << 8,
				pixel_size: T[w++],
				flags: T[w++]
			};
			if (n(E), E.id_length + w > e.length) throw Error(`THREE.TGALoader: No data.`);
			w += E.id_length;
			let D = !1, O = !1, k = !1;
			switch (E.image_type) {
				case 9:
					D = !0, O = !0;
					break;
				case 1:
					O = !0;
					break;
				case 10:
					D = !0;
					break;
				case 2: break;
				case 11:
					D = !0, k = !0;
					break;
				case 3: k = !0;
			}
			let A = new Uint8Array(E.width * E.height * 4), j = r(D, O, E, w, T);
			return u(A, E.width, E.height, j.pixel_data, j.palettes), {
				data: A,
				width: E.width,
				height: E.height,
				flipY: !0,
				generateMipmaps: !0,
				minFilter: Ge$1
			};
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/libs/utif.module.js
	var e$2 = {};
	(function() {
		var t = function() {
			function e(e) {
				this.message = `JPEG error: ` + e;
			}
			return e.prototype = Error(), e.prototype.name = `JpegError`, e.constructor = e, e;
		}(), n = function() {
			var e = new Uint8Array([
				0,
				1,
				8,
				16,
				9,
				2,
				3,
				10,
				17,
				24,
				32,
				25,
				18,
				11,
				4,
				5,
				12,
				19,
				26,
				33,
				40,
				48,
				41,
				34,
				27,
				20,
				13,
				6,
				7,
				14,
				21,
				28,
				35,
				42,
				49,
				56,
				57,
				50,
				43,
				36,
				29,
				22,
				15,
				23,
				30,
				37,
				44,
				51,
				58,
				59,
				52,
				45,
				38,
				31,
				39,
				46,
				53,
				60,
				61,
				54,
				47,
				55,
				62,
				63
			]), n = 4017, i = 799, a = 3406, o = 2276, s = 1567, c = 3784, l = 5793, u = 2896;
			function d(e) {
				e ??= {}, e.w ?? (e.w = -1), this.V = e.n, this.N = e.w;
			}
			function f(e, t) {
				for (var n = 0, r = [], i, a, o = 16, s; o > 0 && !e[o - 1];) o--;
				r.push({
					children: [],
					index: 0
				});
				var c = r[0];
				for (i = 0; i < o; i++) {
					for (a = 0; a < e[i]; a++) {
						for (c = r.pop(), c.children[c.index] = t[n]; c.index > 0;) c = r.pop();
						for (c.index++, r.push(c); r.length <= i;) r.push(s = {
							children: [],
							index: 0
						}), c.children[c.index] = s.children, c = s;
						n++;
					}
					i + 1 < o && (r.push(s = {
						children: [],
						index: 0
					}), c.children[c.index] = s.children, c = s);
				}
				return r[0].children;
			}
			function p(e, t, n) {
				return 64 * ((e.P + 1) * t + n);
			}
			function m(n, i, a, o, s, c, l, u, d, f) {
				f ??= !1;
				var m = a.m, h = a.Z, g = i, v = 0, y = 0, b = 0, x = 0, S, C = 0, w, T, E, D, O, k, A = 0, j, M, N, P;
				function F() {
					if (y > 0) return y--, v >> y & 1;
					if (v = n[i++], v === 255) {
						var e = n[i++];
						if (e) {
							if (e === 220 && f) {
								i += 2;
								var o = r(n, i);
								if (i += 2, o > 0 && o !== a.s) throw new DNLMarkerError(`Found DNL marker (0xFFDC) while parsing scan data`, o);
							} else if (e === 217) {
								if (f) {
									var s = C * 8;
									if (s > 0 && s < a.s / 10) throw new DNLMarkerError("Found EOI marker (0xFFD9) while parsing scan data, possibly caused by incorrect `scanLines` parameter", s);
								}
								throw new EOIMarkerError(`Found EOI marker (0xFFD9) while parsing scan data`);
							}
							throw new t(`unexpected marker`);
						}
					}
					return y = 7, v >>> 7;
				}
				function I(e) {
					for (var n = e;;) {
						switch (n = n[F()], typeof n) {
							case `number`: return n;
							case `object`: continue;
						}
						throw new t(`invalid huffman sequence`);
					}
				}
				function L(e) {
					for (var t = 0; e > 0;) t = t << 1 | F(), e--;
					return t;
				}
				function R(e) {
					if (e === 1) return F() === 1 ? 1 : -1;
					var t = L(e);
					return t >= 1 << e - 1 ? t : t + (-1 << e) + 1;
				}
				function z(t, n) {
					var r = I(t.J), i = r === 0 ? 0 : R(r), a = 1;
					for (t.D[n] = t.Q += i; a < 64;) {
						var o = I(t.i), s = o & 15, c = o >> 4;
						if (s === 0) {
							if (c < 15) break;
							a += 16;
						} else {
							a += c;
							var l = e[a];
							t.D[n + l] = R(s), a++;
						}
					}
				}
				function B(e, t) {
					var n = I(e.J), r = n === 0 ? 0 : R(n) << d;
					e.D[t] = e.Q += r;
				}
				function V(e, t) {
					e.D[t] |= F() << d;
				}
				function H(t, n) {
					if (b > 0) b--;
					else for (var r = c, i = l; r <= i;) {
						var a = I(t.i), o = a & 15, s = a >> 4;
						if (o === 0) {
							if (s < 15) {
								b = L(s) + (1 << s) - 1;
								break;
							}
							r += 16;
						} else {
							r += s;
							var u = e[r];
							t.D[n + u] = R(o) * (1 << d), r++;
						}
					}
				}
				function U(n, r) {
					for (var i = c, a = l, o = 0, s, u; i <= a;) {
						var f = r + e[i], p = n.D[f] < 0 ? -1 : 1;
						switch (x) {
							case 0:
								if (u = I(n.i), s = u & 15, o = u >> 4, s === 0) o < 15 ? (b = L(o) + (1 << o), x = 4) : (o = 16, x = 1);
								else {
									if (s !== 1) throw new t(`invalid ACn encoding`);
									S = R(s), x = o ? 2 : 3;
								}
								continue;
							case 1:
							case 2:
								n.D[f] ? n.D[f] += p * (F() << d) : (o--, o === 0 && (x = x === 2 ? 3 : 0));
								break;
							case 3:
								n.D[f] ? n.D[f] += p * (F() << d) : (n.D[f] = S << d, x = 0);
								break;
							case 4: n.D[f] && (n.D[f] += p * (F() << d));
						}
						i++;
					}
					x === 4 && (b--, b === 0 && (x = 0));
				}
				function W(e, t, n, r, i) {
					var a = n / m | 0, o = n % m;
					C = a * e.A + r;
					var s = o * e.h + i;
					t(e, p(e, C, s));
				}
				function G(e, t, n) {
					C = n / e.P | 0;
					var r = n % e.P;
					t(e, p(e, C, r));
				}
				var K = o.length;
				for (k = h ? c === 0 ? u === 0 ? B : V : u === 0 ? H : U : z, M = K === 1 ? o[0].P * o[0].c : m * a.R; A <= M;) {
					var q = s ? Math.min(M - A, s) : M;
					if (q > 0) {
						for (T = 0; T < K; T++) o[T].Q = 0;
						if (b = 0, K === 1) for (w = o[0], O = 0; O < q; O++) G(w, k, A), A++;
						else for (O = 0; O < q; O++) {
							for (T = 0; T < K; T++) for (w = o[T], N = w.h, P = w.A, E = 0; E < P; E++) for (D = 0; D < N; D++) W(w, k, A, E, D);
							A++;
						}
					}
					if (y = 0, j = _(n, i), !j) break;
					if (j.u && (i = j.offset), j.M >= 65488 && j.M <= 65495) i += 2;
					else break;
				}
				return i - g;
			}
			function h(e, r, d) {
				var f = e.$, p = e.D, m, h, g, _, v, y, b, x, S, C, w, T, E, D, O, k, A;
				if (!f) throw new t(`missing required Quantization Table.`);
				for (var j = 0; j < 64; j += 8) S = p[r + j], C = p[r + j + 1], w = p[r + j + 2], T = p[r + j + 3], E = p[r + j + 4], D = p[r + j + 5], O = p[r + j + 6], k = p[r + j + 7], S *= f[j], (C | w | T | E | D | O | k) === 0 ? (A = l * S + 512 >> 10, d[j] = A, d[j + 1] = A, d[j + 2] = A, d[j + 3] = A, d[j + 4] = A, d[j + 5] = A, d[j + 6] = A, d[j + 7] = A) : (C *= f[j + 1], w *= f[j + 2], T *= f[j + 3], E *= f[j + 4], D *= f[j + 5], O *= f[j + 6], k *= f[j + 7], m = l * S + 128 >> 8, h = l * E + 128 >> 8, g = w, _ = O, v = u * (C - k) + 128 >> 8, x = u * (C + k) + 128 >> 8, y = T << 4, b = D << 4, m = m + h + 1 >> 1, h = m - h, A = g * c + _ * s + 128 >> 8, g = g * s - _ * c + 128 >> 8, _ = A, v = v + b + 1 >> 1, b = v - b, x = x + y + 1 >> 1, y = x - y, m = m + _ + 1 >> 1, _ = m - _, h = h + g + 1 >> 1, g = h - g, A = v * o + x * a + 2048 >> 12, v = v * a - x * o + 2048 >> 12, x = A, A = y * i + b * n + 2048 >> 12, y = y * n - b * i + 2048 >> 12, b = A, d[j] = m + x, d[j + 7] = m - x, d[j + 1] = h + b, d[j + 6] = h - b, d[j + 2] = g + y, d[j + 5] = g - y, d[j + 3] = _ + v, d[j + 4] = _ - v);
				for (var M = 0; M < 8; ++M) S = d[M], C = d[M + 8], w = d[M + 16], T = d[M + 24], E = d[M + 32], D = d[M + 40], O = d[M + 48], k = d[M + 56], (C | w | T | E | D | O | k) === 0 ? (A = l * S + 8192 >> 14, A = A < -2040 ? 0 : A >= 2024 ? 255 : A + 2056 >> 4, p[r + M] = A, p[r + M + 8] = A, p[r + M + 16] = A, p[r + M + 24] = A, p[r + M + 32] = A, p[r + M + 40] = A, p[r + M + 48] = A, p[r + M + 56] = A) : (m = l * S + 2048 >> 12, h = l * E + 2048 >> 12, g = w, _ = O, v = u * (C - k) + 2048 >> 12, x = u * (C + k) + 2048 >> 12, y = T, b = D, m = (m + h + 1 >> 1) + 4112, h = m - h, A = g * c + _ * s + 2048 >> 12, g = g * s - _ * c + 2048 >> 12, _ = A, v = v + b + 1 >> 1, b = v - b, x = x + y + 1 >> 1, y = x - y, m = m + _ + 1 >> 1, _ = m - _, h = h + g + 1 >> 1, g = h - g, A = v * o + x * a + 2048 >> 12, v = v * a - x * o + 2048 >> 12, x = A, A = y * i + b * n + 2048 >> 12, y = y * n - b * i + 2048 >> 12, b = A, S = m + x, k = m - x, C = h + b, O = h - b, w = g + y, D = g - y, T = _ + v, E = _ - v, S < 16 ? S = 0 : S >= 4080 ? S = 255 : S >>= 4, C < 16 ? C = 0 : C >= 4080 ? C = 255 : C >>= 4, w < 16 ? w = 0 : w >= 4080 ? w = 255 : w >>= 4, T < 16 ? T = 0 : T >= 4080 ? T = 255 : T >>= 4, E < 16 ? E = 0 : E >= 4080 ? E = 255 : E >>= 4, D < 16 ? D = 0 : D >= 4080 ? D = 255 : D >>= 4, O < 16 ? O = 0 : O >= 4080 ? O = 255 : O >>= 4, k < 16 ? k = 0 : k >= 4080 ? k = 255 : k >>= 4, p[r + M] = S, p[r + M + 8] = C, p[r + M + 16] = w, p[r + M + 24] = T, p[r + M + 32] = E, p[r + M + 40] = D, p[r + M + 48] = O, p[r + M + 56] = k);
			}
			function g(e, t) {
				for (var n = t.P, r = t.c, i = /* @__PURE__ */ new Int16Array(64), a = 0; a < r; a++) for (var o = 0; o < n; o++) h(t, p(t, a, o), i);
				return t.D;
			}
			function _(e, t, n) {
				n ??= t;
				var i = e.length - 1, a = n < t ? n : t;
				if (t >= i) return null;
				var o = r(e, t);
				if (o >= 65472 && o <= 65534) return {
					u: null,
					M: o,
					offset: t
				};
				for (var s = r(e, a); !(s >= 65472 && s <= 65534);) {
					if (++a >= i) return null;
					s = r(e, a);
				}
				return {
					u: o.toString(16),
					M: s,
					offset: a
				};
			}
			return d.prototype = {
				parse(n, i) {
					i ??= {};
					var a = i.F, o = 0, s = null, c = null, l, u, d = 0;
					function p() {
						var e = r(n, o);
						o += 2;
						var t = o + e - 2, i = _(n, t, o);
						i && i.u && (t = i.offset);
						var a = n.subarray(o, t);
						return o += a.length, a;
					}
					function h(e) {
						for (var t = Math.ceil(e.o / 8 / e.X), n = Math.ceil(e.s / 8 / e.B), r = 0; r < e.W.length; r++) {
							G = e.W[r];
							var i = Math.ceil(Math.ceil(e.o / 8) * G.h / e.X), a = Math.ceil(Math.ceil(e.s / 8) * G.A / e.B), o = t * G.h, s = 64 * (n * G.A) * (o + 1);
							G.D = new Int16Array(s), G.P = i, G.c = a;
						}
						e.m = t, e.R = n;
					}
					var v = [], y = [], b = [], x = r(n, o);
					if (o += 2, x !== 65496) throw new t(`SOI not found`);
					x = r(n, o), o += 2;
					markerLoop: for (; x !== 65497;) {
						var S, C, w;
						switch (x) {
							case 65504:
							case 65505:
							case 65506:
							case 65507:
							case 65508:
							case 65509:
							case 65510:
							case 65511:
							case 65512:
							case 65513:
							case 65514:
							case 65515:
							case 65516:
							case 65517:
							case 65518:
							case 65519:
							case 65534:
								var T = p();
								x === 65504 && T[0] === 74 && T[1] === 70 && T[2] === 73 && T[3] === 70 && T[4] === 0 && (s = {
									version: {
										d: T[5],
										T: T[6]
									},
									K: T[7],
									j: T[8] << 8 | T[9],
									H: T[10] << 8 | T[11],
									S: T[12],
									I: T[13],
									C: T.subarray(14, 14 + 3 * T[12] * T[13])
								}), x === 65518 && T[0] === 65 && T[1] === 100 && T[2] === 111 && T[3] === 98 && T[4] === 101 && (c = {
									version: T[5] << 8 | T[6],
									k: T[7] << 8 | T[8],
									q: T[9] << 8 | T[10],
									a: T[11]
								});
								break;
							case 65499:
								var E = r(n, o), D;
								o += 2;
								for (var O = E + o - 2; o < O;) {
									var k = n[o++], A = /* @__PURE__ */ new Uint16Array(64);
									if (!(k >> 4)) for (C = 0; C < 64; C++) D = e[C], A[D] = n[o++];
									else if (k >> 4 == 1) for (C = 0; C < 64; C++) D = e[C], A[D] = r(n, o), o += 2;
									else throw new t(`DQT - invalid table spec`);
									v[k & 15] = A;
								}
								break;
							case 65472:
							case 65473:
							case 65474:
								if (l) throw new t(`Only single frame JPEGs supported`);
								o += 2, l = {}, l.G = x === 65473, l.Z = x === 65474, l.precision = n[o++];
								var j = r(n, o), M, N = 0, P = 0;
								o += 2, l.s = a || j, l.o = r(n, o), o += 2, l.W = [], l._ = {};
								var F = n[o++];
								for (S = 0; S < F; S++) {
									M = n[o];
									var I = n[o + 1] >> 4, L = n[o + 1] & 15;
									N < I && (N = I), P < L && (P = L);
									var R = n[o + 2];
									w = l.W.push({
										h: I,
										A: L,
										L: R,
										$: null
									}), l._[M] = w - 1, o += 3;
								}
								l.X = N, l.B = P, h(l);
								break;
							case 65476:
								var z = r(n, o);
								for (o += 2, S = 2; S < z;) {
									var B = n[o++], V = /* @__PURE__ */ new Uint8Array(16), H = 0;
									for (C = 0; C < 16; C++, o++) H += V[C] = n[o];
									var U = new Uint8Array(H);
									for (C = 0; C < H; C++, o++) U[C] = n[o];
									S += 17 + H, (B >> 4 ? y : b)[B & 15] = f(V, U);
								}
								break;
							case 65501:
								o += 2, u = r(n, o), o += 2;
								break;
							case 65498:
								var W = ++d === 1 && !a, G;
								o += 2;
								var K = n[o++], q = [];
								for (S = 0; S < K; S++) {
									var J = n[o++], ee = l._[J];
									G = l.W[ee], G.index = J;
									var Y = n[o++];
									G.J = b[Y >> 4], G.i = y[Y & 15], q.push(G);
								}
								var te = n[o++], ne = n[o++], X = n[o++];
								try {
									var re = m(n, o, l, q, u, te, ne, X >> 4, X & 15, W);
									o += re;
								} catch (e) {
									if (e instanceof DNLMarkerError) return this.parse(n, { F: e.s });
									if (e instanceof EOIMarkerError) break markerLoop;
									throw e;
								}
								break;
							case 65500:
								o += 4;
								break;
							case 65535:
								n[o] !== 255 && o--;
								break;
							default:
								var Z = _(n, o - 2, o - 3);
								if (Z && Z.u) {
									o = Z.offset;
									break;
								}
								if (o >= n.length - 1) break markerLoop;
								throw new t(`JpegImage.parse - unknown marker: ` + x.toString(16));
						}
						x = r(n, o), o += 2;
					}
					for (this.width = l.o, this.height = l.s, this.g = s, this.b = c, this.W = [], S = 0; S < l.W.length; S++) {
						G = l.W[S];
						var ie = v[G.L];
						ie && (G.$ = ie), this.W.push({
							index: G.index,
							e: g(l, G),
							l: G.h / l.X,
							t: G.A / l.B,
							P: G.P,
							c: G.c
						});
					}
					this.p = this.W.length;
				},
				Y(e, t, n) {
					n ??= !1;
					var r = this.width / e, i = this.height / t, a, o, s, c, l, u, d, f, p, m, h = 0, g, _ = this.W.length, v = e * t * _, y = new Uint8ClampedArray(v), b = new Uint32Array(e), x = 4294967288, S;
					for (d = 0; d < _; d++) {
						if (a = this.W[d], o = a.l * r, s = a.t * i, h = d, g = a.e, c = a.P + 1 << 3, o !== S) {
							for (l = 0; l < e; l++) f = 0 | l * o, b[l] = (f & x) << 3 | f & 7;
							S = o;
						}
						for (u = 0; u < t; u++) for (f = 0 | u * s, m = c * (f & x) | (f & 7) << 3, l = 0; l < e; l++) y[h] = g[m + b[l]], h += _;
					}
					var C = this.V;
					if (!n && _ === 4 && !C && (C = new Int32Array([
						-256,
						255,
						-256,
						255,
						-256,
						255,
						-256,
						255
					])), C) for (d = 0; d < v;) for (f = 0, p = 0; f < _; f++, d++, p += 2) y[d] = (y[d] * C[p] >> 8) + C[p + 1];
					return y;
				},
				get f() {
					return this.b ? !!this.b.a : this.p === 3 ? !(this.N === 0 || this.W[0].index === 82 && this.W[1].index === 71 && this.W[2].index === 66) : this.N === 1;
				},
				z: function(e) {
					for (var t, n, r, i = 0, a = e.length; i < a; i += 3) t = e[i], n = e[i + 1], r = e[i + 2], e[i] = t - 179.456 + 1.402 * r, e[i + 1] = t + 135.459 - .344 * n - .714 * r, e[i + 2] = t - 226.816 + 1.772 * n;
					return e;
				},
				O: function(e) {
					for (var t, n, r, i, a = 0, o = 0, s = e.length; o < s; o += 4) t = e[o], n = e[o + 1], r = e[o + 2], i = e[o + 3], e[a++] = -122.67195406894 + n * (-660635669420364e-19 * n + .000437130475926232 * r - 54080610064599e-18 * t + .00048449797120281 * i - .154362151871126) + r * (-.000957964378445773 * r + .000817076911346625 * t - .00477271405408747 * i + 1.53380253221734) + t * (.000961250184130688 * t - .00266257332283933 * i + .48357088451265) + i * (-.000336197177618394 * i + .484791561490776), e[a++] = 107.268039397724 + n * (219927104525741e-19 * n - .000640992018297945 * r + .000659397001245577 * t + .000426105652938837 * i - .176491792462875) + r * (-.000778269941513683 * r + .00130872261408275 * t + .000770482631801132 * i - .151051492775562) + t * (.00126935368114843 * t - .00265090189010898 * i + .25802910206845) + i * (-.000318913117588328 * i - .213742400323665), e[a++] = -20.810012546947 + n * (-.000570115196973677 * n - 263409051004589e-19 * r + .0020741088115012 * t - .00288260236853442 * i + .814272968359295) + r * (-153496057440975e-19 * r - .000132689043961446 * t + .000560833691242812 * i - .195152027534049) + t * (.00174418132927582 * t - .00255243321439347 * i + .116935020465145) + i * (-.000343531996510555 * i + .24165260232407);
					return e.subarray(0, a);
				},
				r: function(e) {
					for (var t, n, r, i = 0, a = e.length; i < a; i += 4) t = e[i], n = e[i + 1], r = e[i + 2], e[i] = 434.456 - t - 1.402 * r, e[i + 1] = 119.541 - t + .344 * n + .714 * r, e[i + 2] = 481.816 - t - 1.772 * n;
					return e;
				},
				U: function(e) {
					for (var t, n, r, i, a = 0, o = 0, s = e.length; o < s; o += 4) t = e[o], n = e[o + 1], r = e[o + 2], i = e[o + 3], e[a++] = 255 + t * (-6747147073602441e-20 * t + .0008379262121013727 * n + .0002894718188643294 * r + .003264231057537806 * i - 1.1185611867203937) + n * (26374107616089405e-21 * n - 8626949158638572e-20 * r - .0002748769067499491 * i - .02155688794978967) + r * (-3878099212869363e-20 * r - .0003267808279485286 * i + .0686742238595345) - i * (.0003361971776183937 * i + .7430659151342254), e[a++] = 255 + t * (.00013596372813588848 * t + .000924537132573585 * n + .00010567359618683593 * r + .0004791864687436512 * i - .3109689587515875) + n * (-.00023545346108370344 * n + .0002702845253534714 * r + .0020200308977307156 * i - .7488052167015494) + r * (6834815998235662e-20 * r + .00015168452363460973 * i - .09751927774728933) - i * (.0003189131175883281 * i + .7364883807733168), e[a++] = 255 + t * (13598650411385307e-21 * t + .00012423956175490851 * n + .0004751985097583589 * r - 36729317476630422e-22 * i - .05562186980264034) + n * (.00016141380598724676 * n + .0009692239130725186 * r + .0007782692450036253 * i - .44015232367526463) + r * (5.068882914068769e-7 * r + .0017778369011375071 * i - .7591454649749609) - i * (.0003435319965105553 * i + .7063770186160144);
					return e.subarray(0, a);
				},
				getData: function(e) {
					var n = e.width, r = e.height, i = e.forceRGB, a = e.isSourcePDF;
					if (this.p > 4) throw new t(`Unsupported color mode`);
					var o = this.Y(n, r, a);
					if (this.p === 1 && i) {
						for (var s = o.length, c = new Uint8ClampedArray(s * 3), l = 0, u = 0; u < s; u++) {
							var d = o[u];
							c[l++] = d, c[l++] = d, c[l++] = d;
						}
						return c;
					}
					if (this.p === 3 && this.f) return this.z(o);
					if (this.p === 4) {
						if (this.f) return i ? this.O(o) : this.r(o);
						if (i) return this.U(o);
					}
					return o;
				}
			}, d;
		}();
		function r(e, t) {
			return e[t] << 8 | e[t + 1];
		}
		e$2.JpegDecoder = n;
	})(), e$2.encodeImage = function(t, n, r, i) {
		var a = {
			t256: [n],
			t257: [r],
			t258: [
				8,
				8,
				8,
				8
			],
			t259: [1],
			t262: [2],
			t273: [1e3],
			t277: [4],
			t278: [r],
			t279: [n * r * 4],
			t282: [[72, 1]],
			t283: [[72, 1]],
			t284: [1],
			t286: [[0, 1]],
			t287: [[0, 1]],
			t296: [1],
			t305: [`Photopea (UTIF.js)`],
			t338: [1]
		};
		if (i) for (var o in i) a[o] = i[o];
		for (var s = new Uint8Array(e$2.encode([a])), c = new Uint8Array(t), l = new Uint8Array(1e3 + n * r * 4), o = 0; o < s.length; o++) l[o] = s[o];
		for (var o = 0; o < c.length; o++) l[1e3 + o] = c[o];
		return l.buffer;
	}, e$2.encode = function(t) {
		var n = /* @__PURE__ */ new Uint8Array(2e4), r = 4, i = e$2._binBE;
		n[0] = n[1] = 77, i.writeUshort(n, 2, 42);
		var a = 8;
		i.writeUint(n, r, a), r += 4;
		for (var o = 0; o < t.length; o++) {
			var s = e$2._writeIFD(i, e$2._types.basic, n, a, t[o]);
			a = s[1], o < t.length - 1 && (a & 3 && (a += 4 - (a & 3)), i.writeUint(n, s[0], a));
		}
		return n.slice(0, a).buffer;
	}, e$2.decode = function(t, n) {
		n ??= {
			parseMN: !0,
			debug: !1
		};
		var r = new Uint8Array(t), i = 0, a = e$2._binBE.readASCII(r, i, 2);
		i += 2;
		var o = a == `II` ? e$2._binLE : e$2._binBE;
		o.readUshort(r, i), i += 2;
		var s = o.readUint(r, i);
		i += 4;
		for (var c = [];;) {
			var l = o.readUshort(r, s), u = o.readUshort(r, s + 4);
			if (l != 0 && (u < 1 || 13 < u)) {
				log(`error in TIFF`);
				break;
			}
			if (e$2._readIFD(o, r, s, c, 0, n), s = o.readUint(r, s + 2 + l * 12), s == 0) break;
		}
		return c;
	}, e$2.decodeImage = function(t, n, r) {
		if (!n.data) {
			var i = new Uint8Array(t), a = e$2._binBE.readASCII(i, 0, 2);
			if (n.t256 != null) {
				n.isLE = a == `II`, n.width = n.t256[0], n.height = n.t257[0];
				var o = n.t259 ? n.t259[0] : 1, s = n.t266 ? n.t266[0] : 1;
				n.t284 && n.t284[0] == 2 && log(`PlanarConfiguration 2 should not be used!`), o == 7 && n.t258 && n.t258.length > 3 && (n.t258 = n.t258.slice(0, 3));
				var c = n.t277 ? n.t277[0] : 1, l = (n.t258 ? n.t258[0] : 1) * c;
				o == 1 && n.t279 != null && n.t278 && n.t262[0] == 32803 && (l = Math.round(n.t279[0] * 8 / (n.width * n.t278[0]))), n.t50885 && n.t50885[0] == 4 && (l = n.t258[0] * 3);
				var u = Math.ceil(n.width * l / 8) * 8, d = n.t273;
				(d == null || n.t322) && (d = n.t324);
				var f = n.t279;
				o == 1 && d.length == 1 && (f = [n.height * (u >>> 3)]), (f == null || n.t322) && (f = n.t325);
				var p = new Uint8Array(n.height * (u >>> 3)), m = 0;
				if (n.t322 != null) {
					var h = n.t322[0], g = n.t323[0], _ = Math.floor((n.width + h - 1) / h), v = Math.floor((n.height + g - 1) / g), y = new Uint8Array(Math.ceil(h * g * l / 8) | 0);
					console.log(`====`, _, v);
					for (var b = 0; b < v; b++) for (var x = 0; x < _; x++) {
						var S = b * _ + x;
						y.fill(0), e$2.decode._decompress(n, r, i, d[S], f[S], o, y, 0, s, h, g), o == 6 ? p = y : e$2._copyTile(y, Math.ceil(h * l / 8) | 0, g, p, Math.ceil(n.width * l / 8) | 0, n.height, Math.ceil(x * h * l / 8) | 0, b * g);
					}
					m = p.length * 8;
				} else {
					if (d == null) return;
					var C = n.t278 ? n.t278[0] : n.height;
					C = Math.min(C, n.height);
					for (var S = 0; S < d.length; S++) e$2.decode._decompress(n, r, i, d[S], f[S], o, p, Math.ceil(m / 8) | 0, s, n.width, C), m += u * C;
					m = Math.min(m, p.length * 8);
				}
				n.data = new Uint8Array(p.buffer, 0, Math.ceil(m / 8) | 0);
			}
		}
	}, e$2.decode._decompress = function(t, n, r, i, a, o, s, c, l, u, d) {
		if (t.t271 && t.t271[0] == `Panasonic` && t.t45 && t.t45[0] == 6 && (o = 34316), o == 1) for (var f = 0; f < a; f++) s[c + f] = r[i + f];
		else if (o == 2) e$2.decode._decodeG2(r, i, a, s, c, u, l);
		else if (o == 3) e$2.decode._decodeG3(r, i, a, s, c, u, l, t.t292 ? (t.t292[0] & 1) == 1 : !1);
		else if (o == 4) e$2.decode._decodeG4(r, i, a, s, c, u, l);
		else if (o == 5) e$2.decode._decodeLZW(r, i, a, s, c, 8);
		else if (o == 6) e$2.decode._decodeOldJPEG(t, r, i, a, s, c);
		else if (o == 7 || o == 34892) e$2.decode._decodeNewJPEG(t, r, i, a, s, c);
		else if (o == 8 || o == 32946) {
			var p = new Uint8Array(r.buffer, i + 2, a - 6), m = e$2._inflateRaw(p);
			c + m.length <= s.length && s.set(m, c);
		} else o == 9 ? e$2.decode._decodeVC5(r, i, a, s, c, t.t33422) : o == 32767 ? e$2.decode._decodeARW(t, r, i, a, s, c) : o == 32773 ? e$2.decode._decodePackBits(r, i, a, s, c) : o == 32809 ? e$2.decode._decodeThunder(r, i, a, s, c) : o == 34316 ? e$2.decode._decodePanasonic(t, r, i, a, s, c) : o == 34713 ? e$2.decode._decodeNikon(t, n, r, i, a, s, c) : o == 34676 ? e$2.decode._decodeLogLuv32(t, r, i, a, s, c) : log(`Unknown compression`, o);
		var h = t.t258 ? Math.min(32, t.t258[0]) : 1, g = t.t277 ? t.t277[0] : 1, _ = h * g >>> 3, v = Math.ceil(h * g * u / 8);
		if (h == 16 && !t.isLE && t.t33422 == null) for (var y = 0; y < d; y++) for (var b = c + y * v, x = 1; x < v; x += 2) {
			var S = s[b + x];
			s[b + x] = s[b + x - 1], s[b + x - 1] = S;
		}
		if (t.t317 && t.t317[0] == 2) for (var y = 0; y < d; y++) {
			var C = c + y * v;
			if (h == 16) for (var f = _; f < v; f += 2) {
				var w = (s[C + f + 1] << 8 | s[C + f]) + (s[C + f - _ + 1] << 8 | s[C + f - _]);
				s[C + f] = w & 255, s[C + f + 1] = w >>> 8 & 255;
			}
			else if (g == 3) for (var f = 3; f < v; f += 3) s[C + f] = s[C + f] + s[C + f - 3] & 255, s[C + f + 1] = s[C + f + 1] + s[C + f - 2] & 255, s[C + f + 2] = s[C + f + 2] + s[C + f - 1] & 255;
			else for (var f = _; f < v; f++) s[C + f] = s[C + f] + s[C + f - _] & 255;
		}
	}, e$2.decode._decodePanasonic = function(e, t, n, r, i, a) {
		var o = t.buffer, s = e.t2[0], c = e.t3[0], l = e.t10[0], u = e.t45[0], d = 0, f = 0, p = 0, m = 0, h = u == 6 ? /* @__PURE__ */ new Uint32Array(18) : /* @__PURE__ */ new Uint8Array(16), g, _, v, y = [0, 0], b = [0, 0], x, S = 0, C, w, T, E, D = /* @__PURE__ */ new Uint8Array(16384), O = new Uint16Array(i.buffer);
		function k(e) {
			if (p == 0) {
				var t = new Uint8Array(o, n + f + 8184, 8200), r = new Uint8Array(o, n + f, 8184);
				D.set(t), D.set(r, t.length), f += 16384;
			}
			if (u == 5) for (g = 0; g < 16; g++) h[g] = D[p++], p &= 16383;
			else return p = p - e & 131071, m = p >> 3 ^ 16368, (D[m] | D[m + 1] << 8) >> (p & 7) & ~(-1 << e);
		}
		function A(e) {
			return D[p + 15 - e];
		}
		function j() {
			h[0] = A(0) << 6 | A(1) >> 2, h[1] = ((A(1) & 3) << 12 | A(2) << 4 | A(3) >> 4) & 16383, h[2] = A(3) >> 2 & 3, h[3] = (A(3) & 3) << 8 | A(4), h[4] = A(5) << 2 | A(6) >> 6, h[5] = (A(6) & 63) << 4 | A(7) >> 4, h[6] = A(7) >> 2 & 3, h[7] = (A(7) & 3) << 8 | A(8), h[8] = A(9) << 2 & 1020 | A(10) >> 6, h[9] = (A(10) << 4 | A(11) >> 4) & 1023, h[10] = A(11) >> 2 & 3, h[11] = (A(11) & 3) << 8 | A(12), h[12] = (A(13) << 2 & 1020 | A(14) >> 6) & 1023, h[13] = (A(14) << 4 | A(15) >> 4) & 1023, p += 16, m = 0;
		}
		function M() {
			h[0] = A(0) << 4 | A(1) >> 4, h[1] = ((A(1) & 15) << 8 | A(2)) & 4095, h[2] = A(3) >> 6 & 3, h[3] = (A(3) & 63) << 2 | A(4) >> 6, h[4] = (A(4) & 63) << 2 | A(5) >> 6, h[5] = (A(5) & 63) << 2 | A(6) >> 6, h[6] = A(6) >> 4 & 3, h[7] = (A(6) & 15) << 4 | A(7) >> 4, h[8] = (A(7) & 15) << 4 | A(8) >> 4, h[9] = (A(8) & 15) << 4 | A(9) >> 4, h[10] = A(9) >> 2 & 3, h[11] = (A(9) & 3) << 6 | A(10) >> 2, h[12] = (A(10) & 3) << 6 | A(11) >> 2, h[13] = (A(11) & 3) << 6 | A(12) >> 2, h[14] = A(12) & 3, h[15] = A(13), h[16] = A(14), h[17] = A(15), p += 16, m = 0;
		}
		function N() {
			y[0] = 0, y[1] = 0, b[0] = 0, b[1] = 0;
		}
		if (u == 7) throw u;
		if (u == 6) {
			var P = l == 12, F = P ? M : j, I = P ? 14 : 11, L = P ? 128 : 512, R = P ? 2048 : 8192, z = P ? 16383 : 65535, B = P ? 4095 : 16383, V = s / I, H = V * 16, U = P ? 18 : 14;
			for (w = 0; w < c - 15; w += 16) {
				var W = Math.min(16, c - w), G = H * W;
				for (D = new Uint8Array(o, n + d, G), p = 0, d += G, E = 0, T = 0; E < W; E++, T = 0) {
					S = (w + E) * s;
					for (var K = 0; K < V; K++) for (F(), N(), v = 0, C = 0, g = 0; g < I; g++) {
						if (x = g & 1, g % 3 == 2) {
							var q = m < U ? h[m++] : 0;
							q == 3 && (q = 4), C = L << q, v = 1 << q;
						}
						var J = m < U ? h[m++] : 0;
						y[x] ? (J *= v, C < R && b[x] > C && (J += b[x] - C), b[x] = J) : (y[x] = J, J ? b[x] = J : J = b[x]), O[S + T++] = J - 15 <= z ? J - 15 & z : J + 2147483633 >> 31 & B;
					}
				}
			}
		} else if (u == 5) {
			var ee = l == 12 ? 10 : 9;
			for (w = 0; w < c; w++) for (T = 0; T < s; T += ee) k(0), l == 12 ? (O[S++] = ((h[1] & 15) << 8) + h[0], O[S++] = 16 * h[2] + (h[1] >> 4), O[S++] = ((h[4] & 15) << 8) + h[3], O[S++] = 16 * h[5] + (h[4] >> 4), O[S++] = ((h[7] & 15) << 8) + h[6], O[S++] = 16 * h[8] + (h[7] >> 4), O[S++] = ((h[10] & 15) << 8) + h[9], O[S++] = 16 * h[11] + (h[10] >> 4), O[S++] = ((h[13] & 15) << 8) + h[12], O[S++] = 16 * h[14] + (h[13] >> 4)) : l == 14 && (O[S++] = h[0] + ((h[1] & 63) << 8), O[S++] = (h[1] >> 6) + 4 * h[2] + ((h[3] & 15) << 10), O[S++] = (h[3] >> 4) + 16 * h[4] + ((h[5] & 3) << 12), O[S++] = ((h[5] & 252) >> 2) + (h[6] << 6), O[S++] = h[7] + ((h[8] & 63) << 8), O[S++] = (h[8] >> 6) + 4 * h[9] + ((h[10] & 15) << 10), O[S++] = (h[10] >> 4) + 16 * h[11] + ((h[12] & 3) << 12), O[S++] = ((h[12] & 252) >> 2) + (h[13] << 6), O[S++] = h[14] + ((h[15] & 63) << 8));
		} else if (u == 4) for (w = 0; w < c; w++) for (T = 0; T < s; T++) g = T % 14, x = g & 1, g == 0 && N(), g % 3 == 2 && (v = 4 >> 3 - k(2)), b[x] ? (_ = k(8), _ != 0 && (y[x] -= 128 << v, (y[x] < 0 || v == 4) && (y[x] &= ~(-1 << v)), y[x] += _ << v)) : (b[x] = k(8), (b[x] || g > 11) && (y[x] = b[x] << 4 | k(4))), O[S++] = y[T & 1];
		else throw u;
	}, e$2.decode._decodeVC5 = function() {
		var t = [
			1,
			0,
			1,
			0,
			2,
			2,
			1,
			1,
			3,
			7,
			1,
			2,
			5,
			25,
			1,
			3,
			6,
			48,
			1,
			4,
			6,
			54,
			1,
			5,
			7,
			111,
			1,
			8,
			7,
			99,
			1,
			6,
			7,
			105,
			12,
			0,
			7,
			107,
			1,
			7,
			8,
			209,
			20,
			0,
			8,
			212,
			1,
			9,
			8,
			220,
			1,
			10,
			9,
			393,
			1,
			11,
			9,
			394,
			32,
			0,
			9,
			416,
			1,
			12,
			9,
			427,
			1,
			13,
			10,
			887,
			1,
			18,
			10,
			784,
			1,
			14,
			10,
			790,
			1,
			15,
			10,
			835,
			60,
			0,
			10,
			852,
			1,
			16,
			10,
			885,
			1,
			17,
			11,
			1571,
			1,
			19,
			11,
			1668,
			1,
			20,
			11,
			1669,
			100,
			0,
			11,
			1707,
			1,
			21,
			11,
			1772,
			1,
			22,
			12,
			3547,
			1,
			29,
			12,
			3164,
			1,
			24,
			12,
			3166,
			1,
			25,
			12,
			3140,
			1,
			23,
			12,
			3413,
			1,
			26,
			12,
			3537,
			1,
			27,
			12,
			3539,
			1,
			28,
			13,
			7093,
			1,
			35,
			13,
			6283,
			1,
			30,
			13,
			6331,
			1,
			31,
			13,
			6335,
			180,
			0,
			13,
			6824,
			1,
			32,
			13,
			7072,
			1,
			33,
			13,
			7077,
			320,
			0,
			13,
			7076,
			1,
			34,
			14,
			12565,
			1,
			36,
			14,
			12661,
			1,
			37,
			14,
			12669,
			1,
			38,
			14,
			13651,
			1,
			39,
			14,
			14184,
			1,
			40,
			15,
			28295,
			1,
			46,
			15,
			28371,
			1,
			47,
			15,
			25320,
			1,
			42,
			15,
			25336,
			1,
			43,
			15,
			25128,
			1,
			41,
			15,
			27300,
			1,
			44,
			15,
			28293,
			1,
			45,
			16,
			50259,
			1,
			48,
			16,
			50643,
			1,
			49,
			16,
			50675,
			1,
			50,
			16,
			56740,
			1,
			53,
			16,
			56584,
			1,
			51,
			16,
			56588,
			1,
			52,
			17,
			113483,
			1,
			61,
			17,
			113482,
			1,
			60,
			17,
			101285,
			1,
			55,
			17,
			101349,
			1,
			56,
			17,
			109205,
			1,
			57,
			17,
			109207,
			1,
			58,
			17,
			100516,
			1,
			54,
			17,
			113171,
			1,
			59,
			18,
			202568,
			1,
			62,
			18,
			202696,
			1,
			63,
			18,
			218408,
			1,
			64,
			18,
			218412,
			1,
			65,
			18,
			226340,
			1,
			66,
			18,
			226356,
			1,
			67,
			18,
			226358,
			1,
			68,
			19,
			402068,
			1,
			69,
			19,
			405138,
			1,
			70,
			19,
			405394,
			1,
			71,
			19,
			436818,
			1,
			72,
			19,
			436826,
			1,
			73,
			19,
			452714,
			1,
			75,
			19,
			452718,
			1,
			76,
			19,
			452682,
			1,
			74,
			20,
			804138,
			1,
			77,
			20,
			810279,
			1,
			78,
			20,
			810790,
			1,
			79,
			20,
			873638,
			1,
			80,
			20,
			873654,
			1,
			81,
			20,
			905366,
			1,
			82,
			20,
			905430,
			1,
			83,
			20,
			905438,
			1,
			84,
			21,
			1608278,
			1,
			85,
			21,
			1620557,
			1,
			86,
			21,
			1621582,
			1,
			87,
			21,
			1621583,
			1,
			88,
			21,
			1747310,
			1,
			89,
			21,
			1810734,
			1,
			90,
			21,
			1810735,
			1,
			91,
			21,
			1810863,
			1,
			92,
			21,
			1810879,
			1,
			93,
			22,
			3621725,
			1,
			99,
			22,
			3621757,
			1,
			100,
			22,
			3241112,
			1,
			94,
			22,
			3494556,
			1,
			95,
			22,
			3494557,
			1,
			96,
			22,
			3494622,
			1,
			97,
			22,
			3494623,
			1,
			98,
			23,
			6482227,
			1,
			102,
			23,
			6433117,
			1,
			101,
			23,
			6989117,
			1,
			103,
			23,
			6989119,
			1,
			105,
			23,
			6989118,
			1,
			104,
			23,
			7243449,
			1,
			106,
			23,
			7243512,
			1,
			107,
			24,
			13978233,
			1,
			111,
			24,
			12964453,
			1,
			109,
			24,
			12866232,
			1,
			108,
			24,
			14486897,
			1,
			113,
			24,
			13978232,
			1,
			110,
			24,
			14486896,
			1,
			112,
			24,
			14487026,
			1,
			114,
			24,
			14487027,
			1,
			115,
			25,
			25732598,
			1,
			225,
			25,
			25732597,
			1,
			189,
			25,
			25732596,
			1,
			188,
			25,
			25732595,
			1,
			203,
			25,
			25732594,
			1,
			202,
			25,
			25732593,
			1,
			197,
			25,
			25732592,
			1,
			207,
			25,
			25732591,
			1,
			169,
			25,
			25732590,
			1,
			223,
			25,
			25732589,
			1,
			159,
			25,
			25732522,
			1,
			235,
			25,
			25732579,
			1,
			152,
			25,
			25732575,
			1,
			192,
			25,
			25732489,
			1,
			179,
			25,
			25732573,
			1,
			201,
			25,
			25732472,
			1,
			172,
			25,
			25732576,
			1,
			149,
			25,
			25732488,
			1,
			178,
			25,
			25732566,
			1,
			120,
			25,
			25732571,
			1,
			219,
			25,
			25732577,
			1,
			150,
			25,
			25732487,
			1,
			127,
			25,
			25732506,
			1,
			211,
			25,
			25732548,
			1,
			125,
			25,
			25732588,
			1,
			158,
			25,
			25732486,
			1,
			247,
			25,
			25732467,
			1,
			238,
			25,
			25732508,
			1,
			163,
			25,
			25732552,
			1,
			228,
			25,
			25732603,
			1,
			183,
			25,
			25732513,
			1,
			217,
			25,
			25732587,
			1,
			168,
			25,
			25732520,
			1,
			122,
			25,
			25732484,
			1,
			128,
			25,
			25732562,
			1,
			249,
			25,
			25732505,
			1,
			187,
			25,
			25732504,
			1,
			186,
			25,
			25732483,
			1,
			136,
			25,
			25928905,
			1,
			181,
			25,
			25732560,
			1,
			255,
			25,
			25732500,
			1,
			230,
			25,
			25732482,
			1,
			135,
			25,
			25732555,
			1,
			233,
			25,
			25732568,
			1,
			222,
			25,
			25732583,
			1,
			145,
			25,
			25732481,
			1,
			134,
			25,
			25732586,
			1,
			167,
			25,
			25732521,
			1,
			248,
			25,
			25732518,
			1,
			209,
			25,
			25732480,
			1,
			243,
			25,
			25732512,
			1,
			216,
			25,
			25732509,
			1,
			164,
			25,
			25732547,
			1,
			140,
			25,
			25732479,
			1,
			157,
			25,
			25732544,
			1,
			239,
			25,
			25732574,
			1,
			191,
			25,
			25732564,
			1,
			251,
			25,
			25732478,
			1,
			156,
			25,
			25732546,
			1,
			139,
			25,
			25732498,
			1,
			242,
			25,
			25732557,
			1,
			133,
			25,
			25732477,
			1,
			162,
			25,
			25732515,
			1,
			213,
			25,
			25732584,
			1,
			165,
			25,
			25732514,
			1,
			212,
			25,
			25732476,
			1,
			227,
			25,
			25732494,
			1,
			198,
			25,
			25732531,
			1,
			236,
			25,
			25732530,
			1,
			234,
			25,
			25732529,
			1,
			117,
			25,
			25732528,
			1,
			215,
			25,
			25732527,
			1,
			124,
			25,
			25732526,
			1,
			123,
			25,
			25732525,
			1,
			254,
			25,
			25732524,
			1,
			253,
			25,
			25732523,
			1,
			148,
			25,
			25732570,
			1,
			218,
			25,
			25732580,
			1,
			146,
			25,
			25732581,
			1,
			147,
			25,
			25732569,
			1,
			224,
			25,
			25732533,
			1,
			143,
			25,
			25732540,
			1,
			184,
			25,
			25732541,
			1,
			185,
			25,
			25732585,
			1,
			166,
			25,
			25732556,
			1,
			132,
			25,
			25732485,
			1,
			129,
			25,
			25732563,
			1,
			250,
			25,
			25732578,
			1,
			151,
			25,
			25732501,
			1,
			119,
			25,
			25732502,
			1,
			193,
			25,
			25732536,
			1,
			176,
			25,
			25732496,
			1,
			245,
			25,
			25732553,
			1,
			229,
			25,
			25732516,
			1,
			206,
			25,
			25732582,
			1,
			144,
			25,
			25732517,
			1,
			208,
			25,
			25732558,
			1,
			137,
			25,
			25732543,
			1,
			241,
			25,
			25732466,
			1,
			237,
			25,
			25732507,
			1,
			190,
			25,
			25732542,
			1,
			240,
			25,
			25732551,
			1,
			131,
			25,
			25732554,
			1,
			232,
			25,
			25732565,
			1,
			252,
			25,
			25732475,
			1,
			171,
			25,
			25732493,
			1,
			205,
			25,
			25732492,
			1,
			204,
			25,
			25732491,
			1,
			118,
			25,
			25732490,
			1,
			214,
			25,
			25928904,
			1,
			180,
			25,
			25732549,
			1,
			126,
			25,
			25732602,
			1,
			182,
			25,
			25732539,
			1,
			175,
			25,
			25732545,
			1,
			141,
			25,
			25732559,
			1,
			138,
			25,
			25732537,
			1,
			177,
			25,
			25732534,
			1,
			153,
			25,
			25732503,
			1,
			194,
			25,
			25732606,
			1,
			160,
			25,
			25732567,
			1,
			121,
			25,
			25732538,
			1,
			174,
			25,
			25732497,
			1,
			246,
			25,
			25732550,
			1,
			130,
			25,
			25732572,
			1,
			200,
			25,
			25732474,
			1,
			170,
			25,
			25732511,
			1,
			221,
			25,
			25732601,
			1,
			196,
			25,
			25732532,
			1,
			142,
			25,
			25732519,
			1,
			210,
			25,
			25732495,
			1,
			199,
			25,
			25732605,
			1,
			155,
			25,
			25732535,
			1,
			154,
			25,
			25732499,
			1,
			244,
			25,
			25732510,
			1,
			220,
			25,
			25732600,
			1,
			195,
			25,
			25732607,
			1,
			161,
			25,
			25732604,
			1,
			231,
			25,
			25732473,
			1,
			173,
			25,
			25732599,
			1,
			226,
			26,
			51465122,
			1,
			116,
			26,
			51465123,
			0,
			1
		], n, r, i, a = [
			3,
			3,
			3,
			3,
			2,
			2,
			2,
			1,
			1,
			1
		], o = 24576, s = 16384, c = 8192, l = s | c;
		function u(e) {
			var t = e[1], n = e[0][t >>> 3] >>> 7 - (t & 7) & 1;
			return e[1]++, n;
		}
		function d(e, r) {
			if (n == null) {
				n = {};
				for (var i = 0; i < t.length; i += 4) n[t[i + 1]] = t.slice(i, i + 4);
			}
			for (var a = u(e), o = n[a]; o == null;) a = a << 1 | u(e), o = n[a];
			var s = o[3];
			s != 0 && (s = u(e) == 0 ? s : -s), r[0] = o[2], r[1] = s;
		}
		function f(e, t) {
			for (var n = 0; n < t; n++) (e & 1) == 1 && e++, e >>>= 1;
			return e;
		}
		function p(e, t) {
			return e >> t;
		}
		function m(e, t, n, r, i, a) {
			t[n] = p(p(11 * e[i] - 4 * e[i + a] + e[i + a + a] + 4, 3) + e[r], 1), t[n + a] = p(p(5 * e[i] + 4 * e[i + a] - e[i + a + a] + 4, 3) - e[r], 1);
		}
		function h(e, t, n, r, i, a) {
			var o = e[i - a] - e[i + a], s = e[i], c = e[r];
			t[n] = p(p(o + 4, 3) + s + c, 1), t[n + a] = p(p(-o + 4, 3) + s - c, 1);
		}
		function g(e, t, n, r, i, a) {
			t[n] = p(p(5 * e[i] + 4 * e[i - a] - e[i - a - a] + 4, 3) + e[r], 1), t[n + a] = p(p(11 * e[i] - 4 * e[i - a] + e[i - a - a] + 4, 3) - e[r], 1);
		}
		function _(e) {
			return e = e < 0 ? 0 : e > 4095 ? 4095 : e, e = i[e] >>> 2, e;
		}
		function v(t, n, s, u, p, v) {
			u = new Uint16Array(u.buffer);
			var y = Date.now(), b = e$2._binBE, x = n + s, S, C, w, T, E, D, O, k, A, j;
			n += 4;
			for (var M = v[0] == 1; n < x;) {
				var N = b.readShort(t, n), P = b.readUshort(t, n + 2);
				if (n += 4, N == 12) S = P;
				else if (N == 20) C = P;
				else if (N == 21) w = P;
				else if (N == 48) T = P;
				else if (N == 53) E = P;
				else if (N != 35) {
					if (N == 62) D = P;
					else if (N != 101) {
						if (N == 109) O = P;
						else if (N != 84 && N != 106 && N != 107 && N != 108 && N != 102) {
							if (N == 104) k = P;
							else if (N != 105) {
								var F = N < 0 ? -N : N, I = F & 65280, L = 0;
								if (F & l && (F & c ? (L = P & 65535, L += (F & 255) << 16) : L = P & 65535), (F & o) == o) {
									if (A == null) {
										A = [];
										for (var R = 0; R < 4; R++) A[R] = new Int16Array((C >>> 1) * (w >>> 1));
										j = new Int16Array((C >>> 1) * (w >>> 1)), r = /* @__PURE__ */ new Int16Array(1024);
										for (var R = 0; R < 1024; R++) {
											var z = R - 512, B = Math.abs(z), S = Math.floor(768 * B * B * B / 16581375) + B;
											r[R] = Math.sign(z) * S;
										}
										i = /* @__PURE__ */ new Uint16Array(4096);
										for (var V = 65535, R = 0; R < 4096; R++) {
											var H = V * (113 ** (R / 4095) - 1) / 112;
											i[R] = Math.min(H, V);
										}
									}
									var U = A[D], W = f(C, 1 + a[T]), G = f(w, 1 + a[T]);
									if (T == 0) for (var K = 0; K < G; K++) for (var q = 0; q < W; q++) {
										var J = n + (K * W + q) * 2;
										U[K * (C >>> 1) + q] = t[J] << 8 | t[J + 1];
									}
									else {
										for (var ee = [t, n * 8], Y = [], te = 0, ne = W * G, X = [0, 0], re = 0, P = 0; te < ne;) for (d(ee, X), re = X[0], P = X[1]; re > 0;) Y[te++] = P, re--;
										for (var Z = (T - 1) % 3, ie = Z == 1 ? 0 : W, ae = Z == 0 ? 0 : G, K = 0; K < G; K++) for (var oe = (K + ae) * (C >>> 1) + ie, se = K * W, q = 0; q < W; q++) U[oe + q] = r[Y[se + q] + 512] * E;
										if (Z == 2) {
											for (var k = C >>> 1, ce = W * 2, le = G * 2, K = 0; K < G; K++) for (var q = 0; q < ce; q++) {
												var R = K * 2 * k + q, Q = K * k + q, ue = G * k + Q;
												K == 0 ? m(U, j, R, ue, Q, k) : K == G - 1 ? g(U, j, R, ue, Q, k) : h(U, j, R, ue, Q, k);
											}
											var de = U;
											U = j, j = de;
											for (var K = 0; K < le; K++) for (var q = 0; q < W; q++) {
												var R = K * k + 2 * q, Q = K * k + q, ue = W + Q;
												q == 0 ? m(U, j, R, ue, Q, 1) : q == W - 1 ? g(U, j, R, ue, Q, 1) : h(U, j, R, ue, Q, 1);
											}
											var de = U;
											U = j, j = de;
											for (var fe = [], pe = 2 - ~~((T - 1) / 3), me = 0; me < 3; me++) fe[me] = O >> 14 - me * 2 & 3;
											var he = fe[pe];
											if (he != 0) for (var K = 0; K < le; K++) for (var q = 0; q < ce; q++) {
												var R = K * k + q;
												U[R] = U[R] << he;
											}
										}
									}
									if (T == 9 && D == 3) for (var ge = A[0], _e = A[1], ve = A[2], ye = A[3], K = 0; K < w; K += 2) for (var q = 0; q < C; q += 2) {
										var $ = K * C + q, J = (K >>> 1) * (C >>> 1) + (q >>> 1), be = ge[J], xe = _e[J] - 2048, Se = ve[J] - 2048, Ce = ye[J] - 2048, we = (xe << 1) + be, Te = (Se << 1) + be, Ee = be + Ce, De = be - Ce;
										M ? (u[$] = _(Ee), u[$ + 1] = _(Te), u[$ + C] = _(we), u[$ + C + 1] = _(De)) : (u[$] = _(we), u[$ + 1] = _(Ee), u[$ + C] = _(De), u[$ + C + 1] = _(Te));
									}
									n += L * 4;
								} else if (F == 16388) n += L * 4;
								else if (I != 8192 && I != 8448 && I != 9216) throw F.toString(16);
							}
						}
					}
				}
			}
			console.log(Date.now() - y);
		}
		return v;
	}(), e$2.decode._decodeLogLuv32 = function(e, t, n, r, i, a) {
		for (var o = e.width, s = o * 4, c = 0, l = new Uint8Array(s); c < r;) {
			for (var u = 0; u < s;) {
				var d = t[n + c];
				if (c++, d < 128) {
					for (var f = 0; f < d; f++) l[u + f] = t[n + c + f];
					u += d, c += d;
				} else {
					d -= 126;
					for (var f = 0; f < d; f++) l[u + f] = t[n + c];
					u += d, c++;
				}
			}
			for (var p = 0; p < o; p++) i[a + 0] = l[p], i[a + 1] = l[p + o], i[a + 2] = l[p + o * 2], i[a + 4] = l[p + o * 3], a += 6;
		}
	}, e$2.decode._ljpeg_diff = function(t, n, r) {
		var i = e$2.decode._getbithuff, a = i(t, n, r[0], r), o = i(t, n, a, 0);
		return o & 1 << a - 1 || (o -= (1 << a) - 1), o;
	}, e$2.decode._decodeARW = function(t, n, r, i, a, o) {
		var s = t.t256[0], c = t.t257[0], l = t.t258[0], u = t.isLE ? e$2._binLE : e$2._binBE;
		if (s * c != i && s * c * 1.5 != i) {
			c += 8;
			var d = [
				r,
				0,
				0,
				0
			], f = /* @__PURE__ */ new Uint16Array(32770), p = [
				3857,
				3856,
				3599,
				3342,
				3085,
				2828,
				2571,
				2314,
				2057,
				1800,
				1543,
				1286,
				1029,
				772,
				771,
				768,
				514,
				513
			], m, h, g, _, v, y = 0, b = e$2.decode._ljpeg_diff;
			for (f[0] = 15, g = m = 0; m < 18; m++) for (var x = 32768 >>> (p[m] >>> 8), h = 0; h < x; h++) f[++g] = p[m];
			for (_ = s; _--;) for (v = 0; v < c + 1; v += 2) if (v == c && (v = 1), y += b(n, d, f), v < c) {
				var S = y & 4095;
				e$2.decode._putsF(a, (v * s + _) * l, S << 16 - l);
			}
		} else if (s * c * 1.5 == i) for (var m = 0; m < i; m += 3) {
			var C = n[r + m + 0], w = n[r + m + 1], T = n[r + m + 2];
			a[o + m] = w << 4 | C >>> 4, a[o + m + 1] = C << 4 | T >>> 4, a[o + m + 2] = T << 4 | w >>> 4;
		}
		else {
			var E = /* @__PURE__ */ new Uint16Array(16), v, _, D, O, k, A, j, M, N, m, P, F = new Uint8Array(s + 1);
			for (v = 0; v < c; v++) {
				for (var I = 0; I < s; I++) F[I] = n[r++];
				for (P = 0, _ = 0; _ < s - 30; P += 16) {
					for (O = 2047 & (D = u.readUint(F, P)), k = 2047 & D >>> 11, A = 15 & D >>> 22, j = 15 & D >>> 26, M = 0; M < 4 && 128 << M <= O - k; M++);
					for (N = 30, m = 0; m < 16; m++) m == A ? E[m] = O : m == j ? E[m] = k : (E[m] = ((u.readUshort(F, P + (N >> 3)) >>> (N & 7) & 127) << M) + k, E[m] > 2047 && (E[m] = 2047), N += 7);
					for (m = 0; m < 16; m++, _ += 2) {
						var S = E[m] << 1;
						e$2.decode._putsF(a, (v * s + _) * l, S << 16 - l);
					}
					_ -= _ & 1 ? 1 : 31;
				}
			}
		}
	}, e$2.decode._decodeNikon = function(t, n, r, i, a, o, s) {
		var c = [
			[
				0,
				0,
				1,
				5,
				1,
				1,
				1,
				1,
				1,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				0,
				5,
				4,
				3,
				6,
				2,
				7,
				1,
				0,
				8,
				9,
				11,
				10,
				12
			],
			[
				0,
				0,
				1,
				5,
				1,
				1,
				1,
				1,
				1,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				0,
				57,
				90,
				56,
				39,
				22,
				5,
				4,
				3,
				2,
				1,
				0,
				11,
				12,
				12
			],
			[
				0,
				0,
				1,
				4,
				2,
				3,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
				5,
				4,
				6,
				3,
				7,
				2,
				8,
				1,
				9,
				0,
				10,
				11,
				12
			],
			[
				0,
				0,
				1,
				4,
				3,
				1,
				1,
				1,
				1,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				0,
				5,
				6,
				4,
				7,
				8,
				3,
				9,
				2,
				1,
				0,
				10,
				11,
				12,
				13,
				14
			],
			[
				0,
				0,
				1,
				5,
				1,
				1,
				1,
				1,
				1,
				1,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				8,
				92,
				75,
				58,
				41,
				7,
				6,
				5,
				4,
				3,
				2,
				1,
				0,
				13,
				14
			],
			[
				0,
				0,
				1,
				4,
				2,
				2,
				3,
				1,
				2,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
				7,
				6,
				8,
				5,
				9,
				4,
				10,
				3,
				11,
				12,
				2,
				0,
				1,
				13,
				14
			]
		], l = t.t256[0], u = t.t257[0], d = t.t258[0], f = 0, p = 0, m = e$2.decode._make_decoder, h = e$2.decode._getbithuff, g = n[0].exifIFD.makerNote, _ = g.t150 ? g.t150 : g.t140, v = 0, y = _[v++], b = _[v++];
		(y == 73 || b == 88) && (v += 2110), y == 70 && (f = 2), d == 14 && (f += 3);
		for (var x = [[0, 0], [0, 0]], S = t.isLE ? e$2._binLE : e$2._binBE, C = 0; C < 2; C++) for (var w = 0; w < 2; w++) x[C][w] = S.readShort(_, v), v += 2;
		var T = 1 << d & 32767, E = 0, D = S.readShort(_, v);
		v += 2, D > 1 && (E = Math.floor(T / (D - 1))), y == 68 && b == 32 && E > 0 && (p = S.readShort(_, 562));
		var C, O, k, A, j, M, N = [0, 0], P = m(c[f]), F = [
			i,
			0,
			0,
			0
		];
		for (O = 0; O < u; O++) for (p && O == p && (P = m(c[f + 1])), k = 0; k < l; k++) {
			C = h(r, F, P[0], P), A = C & 15, j = C >>> 4, M = (h(r, F, A - j, 0) << 1) + 1 << j >>> 1, M & 1 << A - 1 || (M -= (1 << A) - (j == 0)), k < 2 ? N[k] = x[O & 1][k] += M : N[k & 1] += M;
			var I = Math.min(Math.max(N[k & 1], 0), (1 << d) - 1), L = (O * l + k) * d;
			e$2.decode._putsF(o, L, I << 16 - d);
		}
	}, e$2.decode._putsF = function(e, t, n) {
		n <<= 8 - (t & 7);
		var r = t >>> 3;
		e[r] |= n >>> 16, e[r + 1] |= n >>> 8, e[r + 2] |= n;
	}, e$2.decode._getbithuff = function(t, n, r, i) {
		var a = 0;
		e$2.decode._get_byte;
		var o, s = n[0], c = n[1], l = n[2], u = n[3];
		if (r == 0 || l < 0) return 0;
		for (; !u && l < r && (o = t[s++]) != -1 && !(u = a && o == 255 && t[s++]);) c = (c << 8) + o, l += 8;
		if (o = c << 32 - l >>> 32 - r, i ? (l -= i[o + 1] >>> 8, o = i[o + 1] & 255) : l -= r, l < 0) throw `e`;
		return n[0] = s, n[1] = c, n[2] = l, n[3] = u, o;
	}, e$2.decode._make_decoder = function(e) {
		var t, n, r, i, a, o = [];
		for (t = 16; t != 0 && !e[t]; t--);
		var s = 17;
		for (o[0] = t, r = n = 1; n <= t; n++) for (i = 0; i < e[n]; i++, ++s) for (a = 0; a < 1 << t - n; a++) r <= 1 << t && (o[r++] = n << 8 | e[s]);
		return o;
	}, e$2.decode._decodeNewJPEG = function(t, n, r, i, a, o) {
		i = Math.min(i, n.length - r);
		var s = t.t347, c = s ? s.length : 0, l = new Uint8Array(c + i);
		if (s) {
			for (var u = 216, d = 217, f = 0, p = 0; p < c - 1 && (s[p] != 255 || s[p + 1] != d); p++) l[f++] = s[p];
			var m = n[r], h = n[r + 1];
			(m != 255 || h != u) && (l[f++] = m, l[f++] = h);
			for (var p = 2; p < i; p++) l[f++] = n[r + p];
		} else for (var p = 0; p < i; p++) l[p] = n[r + p];
		if (t.t262[0] == 32803 || t.t259[0] == 7 && t.t262[0] == 34892) {
			var g = t.t258[0], _ = e$2.LosslessJpegDecode(l), v = _.length;
			if (g == 16) {
				if (t.isLE) for (var p = 0; p < v; p++) a[o + (p << 1)] = _[p] & 255, a[o + (p << 1) + 1] = _[p] >>> 8;
				else for (var p = 0; p < v; p++) a[o + (p << 1)] = _[p] >>> 8, a[o + (p << 1) + 1] = _[p] & 255;
			} else if (g == 14 || g == 12 || g == 10) for (var y = 16 - g, p = 0; p < v; p++) e$2.decode._putsF(a, p * g, _[p] << y);
			else if (g == 8) for (var p = 0; p < v; p++) a[o + p] = _[p];
			else throw Error(`unsupported bit depth ` + g);
		} else {
			var b = new e$2.JpegDecoder();
			b.parse(l);
			for (var x = b.getData({
				width: b.width,
				height: b.height,
				forceRGB: !0,
				isSourcePDF: !1
			}), p = 0; p < x.length; p++) a[o + p] = x[p];
		}
		t.t262[0] == 6 && (t.t262[0] = 2);
	}, e$2.decode._decodeOldJPEGInit = function(e, t, n, r) {
		var i = 216, a = 219, o = 196, s = 221, c = 192, l = 218, u = 0, d = 0, f, p, m = !1, h, g, _, v = e.t513, y = v ? v[0] : 0, b = e.t514, x = b ? b[0] : 0, S = e.t324 || e.t273 || v, C = e.t530, w = 0, T = 0, E = e.t277 ? e.t277[0] : 1, D = e.t515;
		if (S && (d = S[0], m = S.length > 1), !m) {
			if (t[n] == 255 && t[n + 1] == i) return { jpegOffset: n };
			if (v != null && (t[n + y] == 255 && t[n + y + 1] == i ? u = n + y : log(`JPEGInterchangeFormat does not point to SOI`), b == null ? log(`JPEGInterchangeFormatLength field is missing`) : (y >= d || y + x <= d) && log(`JPEGInterchangeFormatLength field value is invalid`), u != null)) return { jpegOffset: u };
		}
		if (C != null && (w = C[0], T = C[1]), v != null && b != null) {
			if (x >= 2 && y + x <= d) {
				for (f = t[n + y + x - 2] == 255 && t[n + y + x - 1] == i ? new Uint8Array(x - 2) : new Uint8Array(x), h = 0; h < f.length; h++) f[h] = t[n + y + h];
				log(`Incorrect JPEG interchange format: using JPEGInterchangeFormat offset to derive tables`);
			} else log(`JPEGInterchangeFormat+JPEGInterchangeFormatLength > offset to first strip or tile`);
		}
		if (f == null) {
			var O = 0, k = [];
			k[O++] = 255, k[O++] = i;
			var A = e.t519;
			if (A == null) throw Error(`JPEGQTables tag is missing`);
			for (h = 0; h < A.length; h++) for (k[O++] = 255, k[O++] = a, k[O++] = 0, k[O++] = 67, k[O++] = h, g = 0; g < 64; g++) k[O++] = t[n + A[h] + g];
			for (_ = 0; _ < 2; _++) {
				var j = e[_ == 0 ? `t520` : `t521`];
				if (j == null) throw Error((_ == 0 ? `JPEGDCTables` : `JPEGACTables`) + ` tag is missing`);
				for (h = 0; h < j.length; h++) {
					k[O++] = 255, k[O++] = o;
					var M = 19;
					for (g = 0; g < 16; g++) M += t[n + j[h] + g];
					for (k[O++] = M >>> 8, k[O++] = M & 255, k[O++] = h | _ << 4, g = 0; g < 16; g++) k[O++] = t[n + j[h] + g];
					for (g = 0; g < M; g++) k[O++] = t[n + j[h] + 16 + g];
				}
			}
			if (k[O++] = 255, k[O++] = c, k[O++] = 0, k[O++] = 8 + 3 * E, k[O++] = 8, k[O++] = e.height >>> 8 & 255, k[O++] = e.height & 255, k[O++] = e.width >>> 8 & 255, k[O++] = e.width & 255, k[O++] = E, E == 1) k[O++] = 1, k[O++] = 17, k[O++] = 0;
			else for (h = 0; h < 3; h++) k[O++] = h + 1, k[O++] = h == 0 ? (w & 15) << 4 | T & 15 : 17, k[O++] = h;
			D != null && D[0] != 0 && (k[O++] = 255, k[O++] = s, k[O++] = 0, k[O++] = 4, k[O++] = D[0] >>> 8 & 255, k[O++] = D[0] & 255), f = new Uint8Array(k);
		}
		var N = -1;
		for (h = 0; h < f.length - 1;) {
			if (f[h] == 255 && f[h + 1] == c) {
				N = h;
				break;
			}
			h++;
		}
		if (N == -1) {
			var P = new Uint8Array(f.length + 10 + 3 * E);
			P.set(f);
			var F = f.length;
			if (N = f.length, f = P, f[F++] = 255, f[F++] = c, f[F++] = 0, f[F++] = 8 + 3 * E, f[F++] = 8, f[F++] = e.height >>> 8 & 255, f[F++] = e.height & 255, f[F++] = e.width >>> 8 & 255, f[F++] = e.width & 255, f[F++] = E, E == 1) f[F++] = 1, f[F++] = 17, f[F++] = 0;
			else for (h = 0; h < 3; h++) f[F++] = h + 1, f[F++] = h == 0 ? (w & 15) << 4 | T & 15 : 17, f[F++] = h;
		}
		if (t[d] == 255 && t[d + 1] == l) {
			var I = t[d + 2] << 8 | t[d + 3];
			for (p = new Uint8Array(I + 2), p[0] = t[d], p[1] = t[d + 1], p[2] = t[d + 2], p[3] = t[d + 3], h = 0; h < I - 2; h++) p[h + 4] = t[d + h + 4];
		} else {
			p = new Uint8Array(8 + 2 * E);
			var L = 0;
			if (p[L++] = 255, p[L++] = l, p[L++] = 0, p[L++] = 6 + 2 * E, p[L++] = E, E == 1) p[L++] = 1, p[L++] = 0;
			else for (h = 0; h < 3; h++) p[L++] = h + 1, p[L++] = h << 4 | h;
			p[L++] = 0, p[L++] = 63, p[L++] = 0;
		}
		return {
			jpegOffset: n,
			tables: f,
			sosMarker: p,
			sofPosition: N
		};
	}, e$2.decode._decodeOldJPEG = function(t, n, r, i, a, o) {
		var s, c, l, u, d, f = e$2.decode._decodeOldJPEGInit(t, n, r, i);
		if (f.jpegOffset != null) for (c = r + i - f.jpegOffset, u = new Uint8Array(c), s = 0; s < c; s++) u[s] = n[f.jpegOffset + s];
		else {
			for (l = f.tables.length, u = new Uint8Array(l + f.sosMarker.length + i + 2), u.set(f.tables), d = l, u[f.sofPosition + 5] = t.height >>> 8 & 255, u[f.sofPosition + 6] = t.height & 255, u[f.sofPosition + 7] = t.width >>> 8 & 255, u[f.sofPosition + 8] = t.width & 255, (n[r] != 255 || n[r + 1] != SOS) && (u.set(f.sosMarker, d), d += sosMarker.length), s = 0; s < i; s++) u[d++] = n[r + s];
			u[d++] = 255, u[d++] = EOI;
		}
		var p = new e$2.JpegDecoder();
		p.parse(u);
		for (var m = p.getData({
			width: p.width,
			height: p.height,
			forceRGB: !0,
			isSourcePDF: !1
		}), s = 0; s < m.length; s++) a[o + s] = m[s];
		t.t262 && t.t262[0] == 6 && (t.t262[0] = 2);
	}, e$2.decode._decodePackBits = function(e, t, n, r, i) {
		for (var a = new Int8Array(e.buffer), o = new Int8Array(r.buffer), s = t + n; t < s;) {
			var c = a[t];
			if (t++, c >= 0 && c < 128) for (var l = 0; l < c + 1; l++) o[i] = a[t], i++, t++;
			if (c >= -127 && c < 0) {
				for (var l = 0; l < -c + 1; l++) o[i] = a[t], i++;
				t++;
			}
		}
		return i;
	}, e$2.decode._decodeThunder = function(e, t, n, r, i) {
		for (var a = [
			0,
			1,
			0,
			-1
		], o = [
			0,
			1,
			2,
			3,
			0,
			-3,
			-2,
			-1
		], s = t + n, c = i * 2, l = 0; t < s;) {
			var u = e[t], d = u >>> 6, f = u & 63;
			if (t++, d == 3 && (l = f & 15, r[c >>> 1] |= l << 4 * (1 - c & 1), c++), d == 0) for (var p = 0; p < f; p++) r[c >>> 1] |= l << 4 * (1 - c & 1), c++;
			if (d == 2) for (var p = 0; p < 2; p++) {
				var m = f >>> 3 * (1 - p) & 7;
				m != 4 && (l += o[m], r[c >>> 1] |= l << 4 * (1 - c & 1), c++);
			}
			if (d == 1) for (var p = 0; p < 3; p++) {
				var m = f >>> 2 * (2 - p) & 3;
				m != 2 && (l += a[m], r[c >>> 1] |= l << 4 * (1 - c & 1), c++);
			}
		}
	}, e$2.decode._dmap = {
		1: 0,
		"011": 1,
		"000011": 2,
		"0000011": 3,
		"010": -1,
		"000010": -2,
		"0000010": -3
	}, e$2.decode._lens = (function() {
		var e = function(e, t, n, r) {
			for (var i = 0; i < t.length; i++) e[t[i]] = n + i * r;
		}, t = `00110101,000111,0111,1000,1011,1100,1110,1111,10011,10100,00111,01000,001000,000011,110100,110101,101010,101011,0100111,0001100,0001000,0010111,0000011,0000100,0101000,0101011,0010011,0100100,0011000,00000010,00000011,00011010,00011011,00010010,00010011,00010100,00010101,00010110,00010111,00101000,00101001,00101010,00101011,00101100,00101101,00000100,00000101,00001010,00001011,01010010,01010011,01010100,01010101,00100100,00100101,01011000,01011001,01011010,01011011,01001010,01001011,00110010,00110011,00110100`, n = `0000110111,010,11,10,011,0011,0010,00011,000101,000100,0000100,0000101,0000111,00000100,00000111,000011000,0000010111,0000011000,0000001000,00001100111,00001101000,00001101100,00000110111,00000101000,00000010111,00000011000,000011001010,000011001011,000011001100,000011001101,000001101000,000001101001,000001101010,000001101011,000011010010,000011010011,000011010100,000011010101,000011010110,000011010111,000001101100,000001101101,000011011010,000011011011,000001010100,000001010101,000001010110,000001010111,000001100100,000001100101,000001010010,000001010011,000000100100,000000110111,000000111000,000000100111,000000101000,000001011000,000001011001,000000101011,000000101100,000001011010,000001100110,000001100111`, r = `11011,10010,010111,0110111,00110110,00110111,01100100,01100101,01101000,01100111,011001100,011001101,011010010,011010011,011010100,011010101,011010110,011010111,011011000,011011001,011011010,011011011,010011000,010011001,010011010,011000,010011011`, i = `0000001111,000011001000,000011001001,000001011011,000000110011,000000110100,000000110101,0000001101100,0000001101101,0000001001010,0000001001011,0000001001100,0000001001101,0000001110010,0000001110011,0000001110100,0000001110101,0000001110110,0000001110111,0000001010010,0000001010011,0000001010100,0000001010101,0000001011010,0000001011011,0000001100100,0000001100101`, a = `00000001000,00000001100,00000001101,000000010010,000000010011,000000010100,000000010101,000000010110,000000010111,000000011100,000000011101,000000011110,000000011111`;
		t = t.split(`,`), n = n.split(`,`), r = r.split(`,`), i = i.split(`,`), a = a.split(`,`);
		var o = {}, s = {};
		return e(o, t, 0, 1), e(o, r, 64, 64), e(o, a, 1792, 64), e(s, n, 0, 1), e(s, i, 64, 64), e(s, a, 1792, 64), [o, s];
	})(), e$2.decode._decodeG4 = function(t, n, r, i, a, o, s) {
		for (var c = e$2.decode, l = n << 3, u = 0, d = ``, f = [], p = [], m = 0; m < o; m++) p.push(0);
		p = c._makeDiff(p);
		for (var h = 0, g = 0, _ = 0, v = 0, y = 0, b = 0, x = ``, S = 0, C = Math.ceil(o / 8) * 8; l >>> 3 < n + r;) {
			_ = c._findDiff(p, h + (h == 0 ? 0 : 1), 1 - y), v = c._findDiff(p, _, y);
			var w = 0;
			if (s == 1 && (w = t[l >>> 3] >>> 7 - (l & 7) & 1), s == 2 && (w = t[l >>> 3] >>> (l & 7) & 1), l++, d += w, x == `H`) {
				if (c._lens[y][d] != null) {
					var T = c._lens[y][d];
					d = ``, u += T, T < 64 && (c._addNtimes(f, u, y), h += u, y = 1 - y, u = 0, S--, S == 0 && (x = ``));
				}
			} else d == `0001` && (d = ``, c._addNtimes(f, v - h, y), h = v), d == `001` && (d = ``, x = `H`, S = 2), c._dmap[d] != null && (g = _ + c._dmap[d], c._addNtimes(f, g - h, y), h = g, d = ``, y = 1 - y);
			f.length == o && x == `` && (c._writeBits(f, i, a * 8 + b * C), y = 0, b++, h = 0, p = c._makeDiff(f), f = []);
		}
	}, e$2.decode._findDiff = function(e, t, n) {
		for (var r = 0; r < e.length; r += 2) if (e[r] >= t && e[r + 1] == n) return e[r];
	}, e$2.decode._makeDiff = function(e) {
		var t = [];
		e[0] == 1 && t.push(0, 1);
		for (var n = 1; n < e.length; n++) e[n - 1] != e[n] && t.push(n, e[n]);
		return t.push(e.length, 0, e.length, 1), t;
	}, e$2.decode._decodeG2 = function(t, n, r, i, a, o, s) {
		for (var c = e$2.decode, l = n << 3, u = 0, d = ``, f = [], p = 0, m = 0, h = Math.ceil(o / 8) * 8; l >>> 3 < n + r;) {
			var g = 0;
			s == 1 && (g = t[l >>> 3] >>> 7 - (l & 7) & 1), s == 2 && (g = t[l >>> 3] >>> (l & 7) & 1), l++, d += g, u = c._lens[p][d], u != null && (c._addNtimes(f, u, p), d = ``, u < 64 && (p = 1 - p), f.length == o && (c._writeBits(f, i, a * 8 + m * h), f = [], m++, p = 0, l & 7 && (l += 8 - (l & 7)), u >= 64 && (l += 8)));
		}
	}, e$2.decode._decodeG3 = function(t, n, r, i, a, o, s, c) {
		for (var l = e$2.decode, u = n << 3, d = 0, f = ``, p = [], m = [], h = 0; h < o; h++) p.push(0);
		for (var g = 0, _ = 0, v = 0, y = 0, b = 0, x = -1, S = ``, C = 0, w = !0, T = Math.ceil(o / 8) * 8; u >>> 3 < n + r;) {
			v = l._findDiff(m, g + (g == 0 ? 0 : 1), 1 - b), y = l._findDiff(m, v, b);
			var E = 0;
			if (s == 1 && (E = t[u >>> 3] >>> 7 - (u & 7) & 1), s == 2 && (E = t[u >>> 3] >>> (u & 7) & 1), u++, f += E, w) {
				if (l._lens[b][f] != null) {
					var D = l._lens[b][f];
					f = ``, d += D, D < 64 && (l._addNtimes(p, d, b), b = 1 - b, d = 0);
				}
			} else if (S == `H`) {
				if (l._lens[b][f] != null) {
					var D = l._lens[b][f];
					f = ``, d += D, D < 64 && (l._addNtimes(p, d, b), g += d, b = 1 - b, d = 0, C--, C == 0 && (S = ``));
				}
			} else f == `0001` && (f = ``, l._addNtimes(p, y - g, b), g = y), f == `001` && (f = ``, S = `H`, C = 2), l._dmap[f] != null && (_ = v + l._dmap[f], l._addNtimes(p, _ - g, b), g = _, f = ``, b = 1 - b);
			f.endsWith(`000000000001`) && (x >= 0 && l._writeBits(p, i, a * 8 + x * T), c && (s == 1 && (w = (t[u >>> 3] >>> 7 - (u & 7) & 1) == 1), s == 2 && (w = (t[u >>> 3] >>> (u & 7) & 1) == 1), u++), f = ``, b = 0, x++, g = 0, m = l._makeDiff(p), p = []);
		}
		p.length == o && l._writeBits(p, i, a * 8 + x * T);
	}, e$2.decode._addNtimes = function(e, t, n) {
		for (var r = 0; r < t; r++) e.push(n);
	}, e$2.decode._writeBits = function(e, t, n) {
		for (var r = 0; r < e.length; r++) t[n + r >>> 3] |= e[r] << 7 - (n + r & 7);
	}, e$2.decode._decodeLZW = e$2.decode._decodeLZW = function() {
		var e, t, n, r, i = 0, a = 0, o = 0, s = 0, c = function() {
			var n = e >>> 3, r = (t[n] << 16 | t[n + 1] << 8 | t[n + 2]) >>> 24 - (e & 7) - a & (1 << a) - 1;
			return e += a, r;
		}, l = /* @__PURE__ */ new Uint32Array(16384), u = 0, d = function(e) {
			if (e != u) {
				u = e, o = 1 << e, s = o + 1;
				for (var t = 0; t < s + 1; t++) l[4 * t] = l[4 * t + 3] = t, l[4 * t + 1] = 65535, l[4 * t + 2] = 1;
			}
		}, f = function(e) {
			a = e + 1, i = s + 1;
		}, p = function(e) {
			for (var t = e << 2, i = l[t + 2], a = r + i - 1; t != 65535;) n[a--] = l[t], t = l[t + 1];
			r += i;
		}, m = function(e, t) {
			var n = i << 2, r = e << 2;
			l[n] = l[(t << 2) + 3], l[n + 1] = r, l[n + 2] = l[r + 2] + 1, l[n + 3] = l[r + 3], i++, i + 1 == 1 << a && a != 12 && a++;
		};
		return function(a, l, u, h, g, _) {
			e = l << 3, t = a, n = h, r = g;
			var v = l + u << 3, y = 0, b = 0;
			for (d(_), f(_); e < v && (y = c()) != s;) {
				if (y == o) {
					if (f(_), y = c(), y == s) break;
					p(y);
				} else y < i ? (p(y), m(b, y)) : (m(b, b), p(i - 1));
				b = y;
			}
			return r;
		};
	}(), e$2.tags = {}, e$2._types = function() {
		var e = Array(250);
		return e.fill(0), e = e.concat([
			0,
			0,
			0,
			0,
			4,
			3,
			3,
			3,
			3,
			3,
			0,
			0,
			3,
			0,
			0,
			0,
			3,
			0,
			0,
			2,
			2,
			2,
			2,
			4,
			3,
			0,
			0,
			3,
			4,
			4,
			3,
			3,
			5,
			5,
			3,
			2,
			5,
			5,
			0,
			0,
			0,
			0,
			4,
			4,
			0,
			0,
			3,
			3,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			2,
			2,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			2,
			2,
			3,
			5,
			5,
			3,
			0,
			3,
			3,
			4,
			4,
			4,
			3,
			4,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			3,
			3,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			7,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			4,
			4,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			3,
			3,
			5,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			7,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0
		]), {
			basic: {
				main: e,
				rest: {
					33432: 2,
					33434: 5,
					33437: 5,
					34665: 4,
					34850: 3,
					34853: 4,
					34855: 3,
					34864: 3,
					34866: 4,
					36864: 7,
					36867: 2,
					36868: 2,
					37121: 7,
					37377: 10,
					37378: 5,
					37380: 10,
					37381: 5,
					37383: 3,
					37384: 3,
					37385: 3,
					37386: 5,
					37510: 7,
					37520: 2,
					37521: 2,
					37522: 2,
					40960: 7,
					40961: 3,
					40962: 4,
					40963: 4,
					40965: 4,
					41486: 5,
					41487: 5,
					41488: 3,
					41985: 3,
					41986: 3,
					41987: 3,
					41988: 5,
					41989: 3,
					41990: 3,
					41993: 3,
					41994: 3,
					41995: 7,
					41996: 3,
					42032: 2,
					42033: 2,
					42034: 5,
					42036: 2,
					42037: 2,
					59932: 7
				}
			},
			gps: {
				main: [
					1,
					2,
					5,
					2,
					5,
					1,
					5,
					5,
					0,
					9
				],
				rest: {
					18: 2,
					29: 2
				}
			}
		};
	}(), e$2._readIFD = function(t, n, r, i, a, o) {
		var s = t.readUshort(n, r);
		r += 2;
		var c = {};
		o.debug && log(`   `.repeat(a), i.length - 1, `>>>----------------`);
		for (var l = 0; l < s; l++) {
			var u = t.readUshort(n, r);
			r += 2;
			var d = t.readUshort(n, r);
			r += 2;
			var f = t.readUint(n, r);
			r += 4;
			var p = t.readUint(n, r);
			r += 4;
			var m = [];
			if (d == 1 || d == 7) {
				var h = f < 5 ? r - 4 : p;
				h + f > n.buffer.byteLength && (f = n.buffer.byteLength - h), m = new Uint8Array(n.buffer, h, f);
			}
			if (d == 2) {
				var g = f < 5 ? r - 4 : p, _ = n[g], v = Math.max(0, Math.min(f - 1, n.length - g));
				_ < 128 || v == 0 ? m.push(t.readASCII(n, g, v)) : m = new Uint8Array(n.buffer, g, v);
			}
			if (d == 3) for (var y = 0; y < f; y++) m.push(t.readUshort(n, (f < 3 ? r - 4 : p) + 2 * y));
			if (d == 4 || d == 13) for (var y = 0; y < f; y++) m.push(t.readUint(n, (f < 2 ? r - 4 : p) + 4 * y));
			if (d == 5 || d == 10) for (var b = d == 5 ? t.readUint : t.readInt, y = 0; y < f; y++) m.push([b(n, p + y * 8), b(n, p + y * 8 + 4)]);
			if (d == 8) for (var y = 0; y < f; y++) m.push(t.readShort(n, (f < 3 ? r - 4 : p) + 2 * y));
			if (d == 9) for (var y = 0; y < f; y++) m.push(t.readInt(n, (f < 2 ? r - 4 : p) + 4 * y));
			if (d == 11) for (var y = 0; y < f; y++) m.push(t.readFloat(n, p + y * 4));
			if (d == 12) for (var y = 0; y < f; y++) m.push(t.readDouble(n, p + y * 8));
			if (f != 0 && m.length == 0) {
				if (log(u, `unknown TIFF tag type: `, d, `num:`, f), l == 0) return;
			} else {
				if (o.debug && log(`   `.repeat(a), u, d, e$2.tags[u], m), c[`t` + u] = m, !(u == 330 && c.t272 && c.t272[0] == `DSLR-A100`) && (u == 330 || u == 34665 || u == 34853 || u == 50740 && t.readUshort(n, t.readUint(m, 0)) < 300 || u == 61440)) {
					for (var x = u == 50740 ? [t.readUint(m, 0)] : m, S = [], y = 0; y < x.length; y++) e$2._readIFD(t, n, x[y], S, a + 1, o);
					u == 330 && (c.subIFD = S), u == 34665 && (c.exifIFD = S[0]), u == 34853 && (c.gpsiIFD = S[0]), u == 50740 && (c.dngPrvt = S[0]), u == 61440 && (c.fujiIFD = S[0]);
				}
				if (u == 37500 && o.parseMN) {
					var C = m;
					if (t.readASCII(C, 0, 5) == `Nikon`) c.makerNote = e$2.decode(C.slice(10).buffer)[0];
					else if (t.readASCII(C, 0, 5) == `OLYMP` || t.readASCII(C, 0, 9) == `OM SYSTEM`) {
						var w = [
							8208,
							8224,
							8240,
							8256,
							8272
						], T = [];
						e$2._readIFD(t, C, C[1] == 77 ? 16 : C[5] == 85 ? 12 : 8, T, a + 1, o);
						for (var E = c.makerNote = T.pop(), y = 0; y < w.length; y++) {
							var D = `t` + w[y];
							E[D] != null && (e$2._readIFD(t, C, E[D][0], T, a + 1, o), E[D] = T.pop());
						}
						E.t12288 &&= (e$2._readIFD(t, E.t12288, 0, T, a + 1, o), T.pop());
					} else if (t.readUshort(n, p) < 300 && t.readUshort(n, p + 4) <= 12) {
						var T = [];
						e$2._readIFD(t, n, p, T, a + 1, o), c.makerNote = T[0];
					}
				}
			}
		}
		return i.push(c), o.debug && log(`   `.repeat(a), `<<<---------------`), r;
	}, e$2._writeIFD = function(t, n, r, i, a) {
		var o = Object.keys(a), s = o.length;
		a.exifIFD && s--, a.gpsiIFD && s--, t.writeUshort(r, i, s), i += 2;
		for (var c = i + s * 12 + 4, l = 0; l < o.length; l++) {
			var u = o[l];
			if (u != `t34665` && u != `t34853`) {
				u == `exifIFD` && (u = `t34665`), u == `gpsiIFD` && (u = `t34853`);
				var d = parseInt(u.slice(1)), f = n.main[d];
				if (f ??= n.rest[d], f == null || f == 0) throw Error(`unknown type of tag: ` + d);
				var p = a[u];
				if (d == 34665) {
					var m = e$2._writeIFD(t, n, r, c, a.exifIFD);
					p = [c], c = m[1];
				}
				if (d == 34853) {
					var m = e$2._writeIFD(t, e$2._types.gps, r, c, a.gpsiIFD);
					p = [c], c = m[1];
				}
				f == 2 && (p = p[0] + `\0`);
				var h = p.length;
				t.writeUshort(r, i, d), i += 2, t.writeUshort(r, i, f), i += 2, t.writeUint(r, i, h), i += 4;
				var g = [
					-1,
					1,
					1,
					2,
					4,
					8,
					0,
					1,
					0,
					4,
					8,
					0,
					8
				][f] * h, _ = i;
				if (g > 4 && (t.writeUint(r, i, c), _ = c), f == 1 || f == 7) for (var v = 0; v < h; v++) r[_ + v] = p[v];
				else if (f == 2) t.writeASCII(r, _, p);
				else if (f == 3) for (var v = 0; v < h; v++) t.writeUshort(r, _ + 2 * v, p[v]);
				else if (f == 4) for (var v = 0; v < h; v++) t.writeUint(r, _ + 4 * v, p[v]);
				else if (f == 5 || f == 10) for (var y = f == 5 ? t.writeUint : t.writeInt, v = 0; v < h; v++) {
					var b = p[v], x = b[0], S = b[1];
					if (x == null) throw `e`;
					y(r, _ + 8 * v, x), y(r, _ + 8 * v + 4, S);
				}
				else if (f == 9) for (var v = 0; v < h; v++) t.writeInt(r, _ + 4 * v, p[v]);
				else if (f == 12) for (var v = 0; v < h; v++) t.writeDouble(r, _ + 8 * v, p[v]);
				else throw f;
				g > 4 && (g += g & 1, c += g), i += 4;
			}
		}
		return [i, c];
	}, e$2.toRGBA8 = function(e, t) {
		function n(e) {
			return e < .0031308 ? 12.92 * e : 1.055 * e ** (1 / 2.4) - .055;
		}
		var r = e.width, i = e.height, a = r * i;
		a * 4;
		var o = e.data, s = new Uint8Array(a * 4), c = e.t262 ? e.t262[0] : 2, l = e.t258 ? Math.min(32, e.t258[0]) : 1;
		e.t262 == null && l == 1 && (c = 0);
		var u = e.t277 ? e.t277[0] : e.t258 ? e.t258.length : [
			1,
			1,
			3,
			1,
			1,
			4,
			3
		][c], d = e.t339 ? e.t339[0] : null;
		if (c == 1 && l == 32 && d != 3) throw `e`;
		var f = Math.ceil(u * l * r / 8);
		if (c == 0) {
			t = 1 / 256;
			for (var p = 0; p < i; p++) {
				var m = p * f, h = p * r;
				if (l == 1) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + (g >> 3)] >> 7 - (g & 7) & 1;
					s[_] = s[_ + 1] = s[_ + 2] = (1 - v) * 255, s[_ + 3] = 255;
				}
				if (l == 4) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + (g >> 1)] >> 4 - 4 * (g & 1) & 15;
					s[_] = s[_ + 1] = s[_ + 2] = (15 - v) * 17, s[_ + 3] = 255;
				}
				if (l == 8) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + g];
					s[_] = s[_ + 1] = s[_ + 2] = 255 - v, s[_ + 3] = 255;
				}
				if (l == 16) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, y = m + 2 * g, v = o[y + 1] << 8 | o[y];
					s[_] = s[_ + 1] = s[_ + 2] = Math.min(255, 255 - ~~(v * t)), s[_ + 3] = 255;
				}
			}
		} else if (c == 1) {
			t ??= 1 / 256;
			for (var b = o.length & 3 ? null : new Float32Array(o.buffer), p = 0; p < i; p++) {
				var m = p * f, h = p * r;
				if (l == 1) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + (g >> 3)] >> 7 - (g & 7) & 1;
					s[_] = s[_ + 1] = s[_ + 2] = v * 255, s[_ + 3] = 255;
				}
				if (l == 2) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + (g >> 2)] >> 6 - 2 * (g & 3) & 3;
					s[_] = s[_ + 1] = s[_ + 2] = v * 85, s[_ + 3] = 255;
				}
				if (l == 8) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, v = o[m + g * u];
					s[_] = s[_ + 1] = s[_ + 2] = v, s[_ + 3] = 255;
				}
				if (l == 16) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, y = m + 2 * g, v = o[y + 1] << 8 | o[y];
					s[_] = s[_ + 1] = s[_ + 2] = Math.min(255, ~~(v * t)), s[_ + 3] = 255;
				}
				if (l == 32) for (var g = 0; g < r; g++) {
					var _ = h + g << 2, y = (m >>> 2) + g, v = b[y];
					s[_] = s[_ + 1] = s[_ + 2] = ~~(.5 + 255 * v), s[_ + 3] = 255;
				}
			}
		} else if (c == 2) {
			if (l == 8) {
				if (u == 1) for (var g = 0; g < a; g++) s[4 * g] = s[4 * g + 1] = s[4 * g + 2] = o[g], s[4 * g + 3] = 255;
				if (u == 3) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * 3;
					s[_] = o[x], s[_ + 1] = o[x + 1], s[_ + 2] = o[x + 2], s[_ + 3] = 255;
				}
				if (u >= 4) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * u;
					s[_] = o[x], s[_ + 1] = o[x + 1], s[_ + 2] = o[x + 2], s[_ + 3] = o[x + 3];
				}
			} else if (l == 16) {
				if (u == 4) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * 8 + 1;
					s[_] = o[x], s[_ + 1] = o[x + 2], s[_ + 2] = o[x + 4], s[_ + 3] = o[x + 6];
				}
				if (u == 3) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * 6 + 1;
					s[_] = o[x], s[_ + 1] = o[x + 2], s[_ + 2] = o[x + 4], s[_ + 3] = 255;
				}
			} else if (l == 32) {
				for (var S = new Float32Array(o.buffer), C = 0, g = 0; g < S.length; g++) C = Math.min(C, S[g]);
				if (C < 0) for (var g = 0; g < o.length; g += 4) {
					var w = o[g];
					o[g] = o[g + 3], o[g + 3] = w, w = o[g + 1], o[g + 1] = o[g + 2], o[g + 2] = w;
				}
				for (var T = [], g = 0; g < 65536; g++) T.push(n(g / 65535));
				for (var g = 0; g < S.length; g++) {
					var E = Math.max(0, Math.min(1, S[g]));
					S[g] = T[~~(.5 + E * 65535)];
				}
				if (u == 3) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * 3;
					s[_] = ~~(.5 + S[x] * 255), s[_ + 1] = ~~(.5 + S[x + 1] * 255), s[_ + 2] = ~~(.5 + S[x + 2] * 255), s[_ + 3] = 255;
				}
				else if (u == 4) for (var g = 0; g < a; g++) {
					var _ = g << 2, x = g * 4;
					s[_] = ~~(.5 + S[x] * 255), s[_ + 1] = ~~(.5 + S[x + 1] * 255), s[_ + 2] = ~~(.5 + S[x + 2] * 255), s[_ + 3] = ~~(.5 + S[x + 3] * 255);
				}
				else throw u;
			} else throw l;
		} else if (c == 3) for (var D = e.t320, O = 1 << l, k = l == 8 && u > 1 && e.t338 && e.t338[0] != 0, p = 0; p < i; p++) for (var A = 0; A < r; A++) {
			var g = p * r + A, _ = g << 2, j = 0, M = p * f;
			if (l == 1) j = o[M + (A >>> 3)] >>> 7 - (A & 7) & 1;
			else if (l == 2) j = o[M + (A >>> 2)] >>> 6 - 2 * (A & 3) & 3;
			else if (l == 4) j = o[M + (A >>> 1)] >>> 4 - 4 * (A & 1) & 15;
			else if (l == 8) j = o[M + A * u];
			else throw l;
			s[_] = D[j] >> 8, s[_ + 1] = D[O + j] >> 8, s[_ + 2] = D[O + O + j] >> 8, s[_ + 3] = k ? o[M + A * u + 1] : 255;
		}
		else if (c == 5) for (var N = +(u > 4), g = 0; g < a; g++) {
			var _ = g << 2, P = g * u;
			if (window.UDOC) {
				var F = o[P], I = o[P + 1], L = o[P + 2], R = o[P + 3], z = UDOC.C.cmykToRgb([
					1 / 255 * F,
					1 / 255 * I,
					1 / 255 * L,
					1 / 255 * R
				]);
				s[_] = ~~(.5 + 255 * z[0]), s[_ + 1] = ~~(.5 + 255 * z[1]), s[_ + 2] = ~~(.5 + 255 * z[2]);
			} else {
				var F = 255 - o[P], I = 255 - o[P + 1], L = 255 - o[P + 2], R = (255 - o[P + 3]) * (1 / 255);
				s[_] = ~~(F * R + .5), s[_ + 1] = ~~(I * R + .5), s[_ + 2] = ~~(L * R + .5);
			}
			s[_ + 3] = 255 * (1 - N) + o[P + 4] * N;
		}
		else if (c == 6 && e.t278) for (var B = e.t278[0], p = 0; p < i; p += B) for (var g = p * r, V = B * r, H = 0; H < V; H++) {
			var _ = 4 * (g + H), P = 3 * g + 4 * (H >>> 1), L = o[P + (H & 1)], U = o[P + 2] - 128, W = o[P + 3] - 128, G = L + ((W >> 2) + (W >> 3) + (W >> 5)), K = L - ((U >> 2) + (U >> 4) + (U >> 5)) - ((W >> 1) + (W >> 3) + (W >> 4) + (W >> 5)), q = L + (U + (U >> 1) + (U >> 2) + (U >> 6));
			s[_] = Math.max(0, Math.min(255, G)), s[_ + 1] = Math.max(0, Math.min(255, K)), s[_ + 2] = Math.max(0, Math.min(255, q)), s[_ + 3] = 255;
		}
		else if (c == 32845) for (var p = 0; p < i; p++) for (var A = 0; A < r; A++) {
			var P = (p * r + A) * 6, _ = (p * r + A) * 4, J = o[P + 1] << 8 | o[P], J = 2 ** ((J + .5) / 256 - 64), ee = (o[P + 3] + .5) / 410, Y = (o[P + 5] + .5) / 410, te = 9 * ee / (6 * ee - 16 * Y + 12), ne = 4 * Y / (6 * ee - 16 * Y + 12), X = J, re = te * X / ne, L = X, Z = (1 - te - ne) * X / ne, G = 2.69 * re - 1.276 * L - .414 * Z, K = -1.022 * re + 1.978 * L + .044 * Z, q = .061 * re - .224 * L + 1.163 * Z;
			s[_] = n(Math.min(G, 1)) * 255, s[_ + 1] = n(Math.min(K, 1)) * 255, s[_ + 2] = n(Math.min(q, 1)) * 255, s[_ + 3] = 255;
		}
		else log(`Unknown Photometric interpretation: ` + c);
		return s;
	}, e$2.replaceIMG = function(t) {
		t ??= document.getElementsByTagName(`img`);
		for (var n = [
			`tif`,
			`tiff`,
			`dng`,
			`cr2`,
			`nef`
		], r = 0; r < t.length; r++) {
			var i = t[r], a = i.getAttribute(`src`);
			if (a != null) {
				var o = a.split(`.`).pop().toLowerCase();
				if (n.indexOf(o) != -1) {
					var s = new XMLHttpRequest();
					e$2._xhrs.push(s), e$2._imgs.push(i), s.open(`GET`, a), s.responseType = `arraybuffer`, s.onload = e$2._imgLoaded, s.send();
				}
			}
		}
	}, e$2._xhrs = [], e$2._imgs = [], e$2._imgLoaded = function(t) {
		var n = e$2._xhrs.indexOf(t.target), r = e$2._imgs[n];
		e$2._xhrs.splice(n, 1), e$2._imgs.splice(n, 1), r.setAttribute(`src`, e$2.bufferToURI(t.target.response));
	}, e$2.bufferToURI = function(t) {
		var n = e$2.decode(t), r = n, i = 0, a = r[0];
		n[0].subIFD && (r = r.concat(n[0].subIFD));
		for (var o = 0; o < r.length; o++) {
			var s = r[o];
			if (!(s.t258 == null || s.t258.length < 3)) {
				var c = s.t256 * s.t257;
				c > i && (i = c, a = s);
			}
		}
		e$2.decodeImage(t, a, n);
		var l = e$2.toRGBA8(a), u = a.width, d = a.height, f = document.createElement(`canvas`);
		f.width = u, f.height = d;
		var p = f.getContext(`2d`), m = new ImageData(new Uint8ClampedArray(l.buffer), u, d);
		return p.putImageData(m, 0, 0), f.toDataURL();
	}, e$2._binBE = {
		nextZero: function(e, t) {
			for (; e[t] != 0;) t++;
			return t;
		},
		readUshort: function(e, t) {
			return e[t] << 8 | e[t + 1];
		},
		readShort: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 1], r[1] = t[n + 0], e$2._binBE.i16[0];
		},
		readInt: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 3], r[1] = t[n + 2], r[2] = t[n + 1], r[3] = t[n + 0], e$2._binBE.i32[0];
		},
		readUint: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 3], r[1] = t[n + 2], r[2] = t[n + 1], r[3] = t[n + 0], e$2._binBE.ui32[0];
		},
		readASCII: function(e, t, n) {
			for (var r = ``, i = 0; i < n; i++) r += String.fromCharCode(e[t + i]);
			return r;
		},
		readFloat: function(t, n) {
			for (var r = e$2._binBE.ui8, i = 0; i < 4; i++) r[i] = t[n + 3 - i];
			return e$2._binBE.fl32[0];
		},
		readDouble: function(t, n) {
			for (var r = e$2._binBE.ui8, i = 0; i < 8; i++) r[i] = t[n + 7 - i];
			return e$2._binBE.fl64[0];
		},
		writeUshort: function(e, t, n) {
			e[t] = n >> 8 & 255, e[t + 1] = n & 255;
		},
		writeInt: function(t, n, r) {
			var i = e$2._binBE.ui8;
			e$2._binBE.i32[0] = r, t[n + 3] = i[0], t[n + 2] = i[1], t[n + 1] = i[2], t[n + 0] = i[3];
		},
		writeUint: function(e, t, n) {
			e[t] = n >> 24 & 255, e[t + 1] = n >> 16 & 255, e[t + 2] = n >> 8 & 255, e[t + 3] = (n | 0) & 255;
		},
		writeASCII: function(e, t, n) {
			for (var r = 0; r < n.length; r++) e[t + r] = n.charCodeAt(r);
		},
		writeDouble: function(t, n, r) {
			e$2._binBE.fl64[0] = r;
			for (var i = 0; i < 8; i++) t[n + i] = e$2._binBE.ui8[7 - i];
		}
	}, e$2._binBE.ui8 = /* @__PURE__ */ new Uint8Array(8), e$2._binBE.i16 = new Int16Array(e$2._binBE.ui8.buffer), e$2._binBE.i32 = new Int32Array(e$2._binBE.ui8.buffer), e$2._binBE.ui32 = new Uint32Array(e$2._binBE.ui8.buffer), e$2._binBE.fl32 = new Float32Array(e$2._binBE.ui8.buffer), e$2._binBE.fl64 = new Float64Array(e$2._binBE.ui8.buffer), e$2._binLE = {
		nextZero: e$2._binBE.nextZero,
		readUshort: function(e, t) {
			return e[t + 1] << 8 | e[t];
		},
		readShort: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 0], r[1] = t[n + 1], e$2._binBE.i16[0];
		},
		readInt: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 0], r[1] = t[n + 1], r[2] = t[n + 2], r[3] = t[n + 3], e$2._binBE.i32[0];
		},
		readUint: function(t, n) {
			var r = e$2._binBE.ui8;
			return r[0] = t[n + 0], r[1] = t[n + 1], r[2] = t[n + 2], r[3] = t[n + 3], e$2._binBE.ui32[0];
		},
		readASCII: e$2._binBE.readASCII,
		readFloat: function(t, n) {
			for (var r = e$2._binBE.ui8, i = 0; i < 4; i++) r[i] = t[n + i];
			return e$2._binBE.fl32[0];
		},
		readDouble: function(t, n) {
			for (var r = e$2._binBE.ui8, i = 0; i < 8; i++) r[i] = t[n + i];
			return e$2._binBE.fl64[0];
		},
		writeUshort: function(e, t, n) {
			e[t] = n & 255, e[t + 1] = n >> 8 & 255;
		},
		writeInt: function(t, n, r) {
			var i = e$2._binBE.ui8;
			e$2._binBE.i32[0] = r, t[n + 0] = i[0], t[n + 1] = i[1], t[n + 2] = i[2], t[n + 3] = i[3];
		},
		writeUint: function(e, t, n) {
			e[t] = n >>> 0 & 255, e[t + 1] = n >>> 8 & 255, e[t + 2] = n >>> 16 & 255, e[t + 3] = n >>> 24 & 255;
		},
		writeASCII: e$2._binBE.writeASCII
	}, e$2._copyTile = function(e, t, n, r, i, a, o, s) {
		for (var c = Math.min(t, i - o), l = Math.min(n, a - s), u = 0; u < l; u++) for (var d = (s + u) * i + o, f = u * t, p = 0; p < c; p++) r[d + p] = e[f + p];
	}, e$2._inflateRaw = function() {
		var e = {};
		return e.H = {}, e.H.N = function(t, n) {
			var r = Uint8Array, i = 0, a = 0, o = 0, s = 0, c = 0, l = 0, u = 0, d = 0, f = 0, p, m;
			if (t[0] == 3 && t[1] == 0) return n || new r(0);
			var h = e.H, g = h.b, _ = h.e, v = h.R, y = h.n, b = h.A, x = h.Z, S = h.m, C = n == null;
			for (C && (n = new r(t.length >>> 2 << 5)); i == 0;) if (i = g(t, f, 1), a = g(t, f + 1, 2), f += 3, a == 0) {
				f & 7 && (f += 8 - (f & 7));
				var w = (f >>> 3) + 4, T = t[w - 4] | t[w - 3] << 8;
				C && (n = e.H.W(n, d + T)), n.set(new r(t.buffer, t.byteOffset + w, T), d), f = w + T << 3, d += T;
			} else {
				if (C && (n = e.H.W(n, d + (1 << 17))), a == 1 && (p = S.J, m = S.h, l = 511, u = 31), a == 2) {
					o = _(t, f, 5) + 257, s = _(t, f + 5, 5) + 1, c = _(t, f + 10, 4) + 4, f += 14;
					for (var E = 1, D = 0; D < 38; D += 2) S.Q[D] = 0, S.Q[D + 1] = 0;
					for (var D = 0; D < c; D++) {
						var O = _(t, f + D * 3, 3);
						S.Q[(S.X[D] << 1) + 1] = O, O > E && (E = O);
					}
					f += 3 * c, y(S.Q, E), b(S.Q, E, S.u), p = S.w, m = S.d, f = v(S.u, (1 << E) - 1, o + s, t, f, S.v);
					var k = h.V(S.v, 0, o, S.C);
					l = (1 << k) - 1;
					var A = h.V(S.v, o, s, S.D);
					u = (1 << A) - 1, y(S.C, k), b(S.C, k, p), y(S.D, A), b(S.D, A, m);
				}
				for (;;) {
					var j = p[x(t, f) & l];
					f += j & 15;
					var M = j >>> 4;
					if (!(M >>> 8)) n[d++] = M;
					else if (M == 256) break;
					else {
						var N = d + M - 254;
						if (M > 264) {
							var P = S.q[M - 257];
							N = d + (P >>> 3) + _(t, f, P & 7), f += P & 7;
						}
						var F = m[x(t, f) & u];
						f += F & 15;
						var I = F >>> 4, L = S.c[I], R = (L >>> 4) + g(t, f, L & 15);
						for (f += L & 15; d < N;) n[d] = n[d++ - R], n[d] = n[d++ - R], n[d] = n[d++ - R], n[d] = n[d++ - R];
						d = N;
					}
				}
			}
			return n.length == d ? n : n.slice(0, d);
		}, e.H.W = function(e, t) {
			var n = e.length;
			if (t <= n) return e;
			var r = new Uint8Array(n << 1);
			return r.set(e, 0), r;
		}, e.H.R = function(t, n, r, i, a, o) {
			for (var s = e.H.e, c = e.H.Z, l = 0; l < r;) {
				var u = t[c(i, a) & n];
				a += u & 15;
				var d = u >>> 4;
				if (d <= 15) o[l] = d, l++;
				else {
					var f = 0, p = 0;
					d == 16 ? (p = 3 + s(i, a, 2), a += 2, f = o[l - 1]) : d == 17 ? (p = 3 + s(i, a, 3), a += 3) : d == 18 && (p = 11 + s(i, a, 7), a += 7);
					for (var m = l + p; l < m;) o[l] = f, l++;
				}
			}
			return a;
		}, e.H.V = function(e, t, n, r) {
			for (var i = 0, a = 0, o = r.length >>> 1; a < n;) {
				var s = e[a + t];
				r[a << 1] = 0, r[(a << 1) + 1] = s, s > i && (i = s), a++;
			}
			for (; a < o;) r[a << 1] = 0, r[(a << 1) + 1] = 0, a++;
			return i;
		}, e.H.n = function(t, n) {
			for (var r = e.H.m, i = t.length, a, o, s, c, l, u = r.j, c = 0; c <= n; c++) u[c] = 0;
			for (c = 1; c < i; c += 2) u[t[c]]++;
			var d = r.K;
			for (a = 0, u[0] = 0, o = 1; o <= n; o++) a = a + u[o - 1] << 1, d[o] = a;
			for (s = 0; s < i; s += 2) l = t[s + 1], l != 0 && (t[s] = d[l], d[l]++);
		}, e.H.A = function(t, n, r) {
			for (var i = t.length, a = e.H.m.r, o = 0; o < i; o += 2) if (t[o + 1] != 0) for (var s = o >> 1, c = t[o + 1], l = s << 4 | c, u = n - c, d = t[o] << u, f = d + (1 << u); d != f;) {
				var p = a[d] >>> 15 - n;
				r[p] = l, d++;
			}
		}, e.H.l = function(t, n) {
			for (var r = e.H.m.r, i = 15 - n, a = 0; a < t.length; a += 2) {
				var o = t[a] << n - t[a + 1];
				t[a] = r[o] >>> i;
			}
		}, e.H.M = function(e, t, n) {
			n <<= t & 7;
			var r = t >>> 3;
			e[r] |= n, e[r + 1] |= n >>> 8;
		}, e.H.I = function(e, t, n) {
			n <<= t & 7;
			var r = t >>> 3;
			e[r] |= n, e[r + 1] |= n >>> 8, e[r + 2] |= n >>> 16;
		}, e.H.e = function(e, t, n) {
			return (e[t >>> 3] | e[(t >>> 3) + 1] << 8) >>> (t & 7) & (1 << n) - 1;
		}, e.H.b = function(e, t, n) {
			return (e[t >>> 3] | e[(t >>> 3) + 1] << 8 | e[(t >>> 3) + 2] << 16) >>> (t & 7) & (1 << n) - 1;
		}, e.H.Z = function(e, t) {
			return (e[t >>> 3] | e[(t >>> 3) + 1] << 8 | e[(t >>> 3) + 2] << 16) >>> (t & 7);
		}, e.H.i = function(e, t) {
			return (e[t >>> 3] | e[(t >>> 3) + 1] << 8 | e[(t >>> 3) + 2] << 16 | e[(t >>> 3) + 3] << 24) >>> (t & 7);
		}, e.H.m = function() {
			var e = Uint16Array, t = Uint32Array;
			return {
				K: new e(16),
				j: new e(16),
				X: [
					16,
					17,
					18,
					0,
					8,
					7,
					9,
					6,
					10,
					5,
					11,
					4,
					12,
					3,
					13,
					2,
					14,
					1,
					15
				],
				S: [
					3,
					4,
					5,
					6,
					7,
					8,
					9,
					10,
					11,
					13,
					15,
					17,
					19,
					23,
					27,
					31,
					35,
					43,
					51,
					59,
					67,
					83,
					99,
					115,
					131,
					163,
					195,
					227,
					258,
					999,
					999,
					999
				],
				T: [
					0,
					0,
					0,
					0,
					0,
					0,
					0,
					0,
					1,
					1,
					1,
					1,
					2,
					2,
					2,
					2,
					3,
					3,
					3,
					3,
					4,
					4,
					4,
					4,
					5,
					5,
					5,
					5,
					0,
					0,
					0,
					0
				],
				q: new e(32),
				p: [
					1,
					2,
					3,
					4,
					5,
					7,
					9,
					13,
					17,
					25,
					33,
					49,
					65,
					97,
					129,
					193,
					257,
					385,
					513,
					769,
					1025,
					1537,
					2049,
					3073,
					4097,
					6145,
					8193,
					12289,
					16385,
					24577,
					65535,
					65535
				],
				z: [
					0,
					0,
					0,
					0,
					1,
					1,
					2,
					2,
					3,
					3,
					4,
					4,
					5,
					5,
					6,
					6,
					7,
					7,
					8,
					8,
					9,
					9,
					10,
					10,
					11,
					11,
					12,
					12,
					13,
					13,
					0,
					0
				],
				c: new t(32),
				J: new e(512),
				_: [],
				h: new e(32),
				$: [],
				w: new e(32768),
				C: [],
				v: [],
				d: new e(32768),
				D: [],
				u: new e(512),
				Q: [],
				r: new e(32768),
				s: new t(286),
				Y: new t(30),
				a: new t(19),
				t: new t(15e3),
				k: new e(65536),
				g: new e(32768)
			};
		}(), function() {
			for (var t = e.H.m, n = 32768, r = 0; r < n; r++) {
				var i = r;
				i = (i & 2863311530) >>> 1 | (i & 1431655765) << 1, i = (i & 3435973836) >>> 2 | (i & 858993459) << 2, i = (i & 4042322160) >>> 4 | (i & 252645135) << 4, i = (i & 4278255360) >>> 8 | (i & 16711935) << 8, t.r[r] = (i >>> 16 | i << 16) >>> 17;
			}
			function a(e, t, n) {
				for (; t-- != 0;) e.push(0, n);
			}
			for (var r = 0; r < 32; r++) t.q[r] = t.S[r] << 3 | t.T[r], t.c[r] = t.p[r] << 4 | t.z[r];
			a(t._, 144, 8), a(t._, 112, 9), a(t._, 24, 7), a(t._, 8, 8), e.H.n(t._, 9), e.H.A(t._, 9, t.J), e.H.l(t._, 9), a(t.$, 32, 5), e.H.n(t.$, 5), e.H.A(t.$, 5, t.h), e.H.l(t.$, 5), a(t.Q, 19, 0), a(t.C, 286, 0), a(t.D, 30, 0), a(t.v, 320, 0);
		}(), e.H.N;
	}(), e$2.LosslessJpegDecode = function() {
		var e, t;
		function n() {
			return e[t++];
		}
		function r() {
			return e[t++] << 8 | e[t++];
		}
		function i(e) {
			for (var t = n(), r = [
				0,
				0,
				0,
				255
			], i = [], o = 8, s = 0; s < 16; s++) i[s] = n();
			for (var s = 0; s < 16; s++) for (var c = 0; c < i[s]; c++) {
				var l = a(r, 0, s + 1, 1);
				r[l + 3] = n();
			}
			var u = new Uint8Array(1 << o);
			e[t] = [new Uint8Array(r), u];
			for (var s = 0; s < 1 << o; s++) {
				for (var d = o, f = s, p = 0, m = 0; r[p + 3] == 255 && d != 0;) m = f >> --d & 1, p = r[p + m];
				u[s] = p;
			}
		}
		function a(e, t, n, r) {
			if (e[t + 3] != 255) return 0;
			if (n == 0) return t;
			for (var i = 0; i < 2; i++) {
				e[t + i] == 0 && (e[t + i] = e.length, e.push(0, 0, r, 255));
				var o = a(e, e[t + i], n - 1, r + 1);
				if (o != 0) return o;
			}
			return 0;
		}
		function o(e) {
			for (var t = e.b, n = e.f; t < 25 && e.a < e.d;) {
				var r = e.data[e.a++];
				r == 255 && !e.c && e.a++, n = n << 8 | r, t += 8;
			}
			if (t < 0) throw `e`;
			e.b = t, e.f = n;
		}
		function s(e, t) {
			return t.b < e && o(t), t.f >> (t.b -= e) & 65535 >> 16 - e;
		}
		function c(e, t) {
			var n = e[0], r = 0, i = 255, a = 0;
			t.b < 16 && o(t);
			var s = t.f >> t.b - 8 & 255;
			for (r = e[1][s], i = n[r + 3], t.b -= n[r + 2]; i == 255;) a = t.f >> --t.b & 1, r = n[r + a], i = n[r + 3];
			return i;
		}
		function l(e, t) {
			return e < 32768 >> 16 - t && (e += -(1 << t) + 1), e;
		}
		function u(e, t) {
			var n = c(e, t);
			return n == 0 ? 0 : n == 16 ? -32768 : l(s(n, t), n);
		}
		function d(e, t, n, r, i, a) {
			for (var o = 0, s = 0; s < a; s++) {
				for (var c = s * t, l = 0; l < t; l += i) {
					o++;
					for (var d = 0; d < i; d++) e[c + l + d] = u(r[d], n);
				}
				if (n.e != 0 && o % n.e == 0 && s != 0) {
					for (var f = n.a, p = n.data; p[f] != 255 || !(208 <= p[f + 1] && p[f + 1] <= 215);) f--;
					n.a = f + 2, n.f = 0, n.b = 0;
				}
			}
		}
		function f(e, t) {
			return l(s(e, t), e);
		}
		function p(n, r, i, a, o) {
			for (var s = e.length - t, l = 0; l < s; l += 4) {
				var u = e[t + l];
				e[t + l] = e[t + l + 3], e[t + l + 3] = u;
				var u = e[t + l + 1];
				e[t + l + 1] = e[t + l + 2], e[t + l + 2] = u;
			}
			for (var d = 0; d < o; d++) for (var p = 32768, m = 32768, h = 0; h < r; h += 2) {
				var g = c(a, i), _ = c(a, i);
				g != 0 && (p += f(g, i)), _ != 0 && (m += f(_, i)), n[d * r + h] = p & 65535, n[d * r + h + 1] = m & 65535;
			}
		}
		function m(a) {
			if (e = a, t = 0, r() != 65496) throw `e`;
			for (var o = [], s = 0, c = 0, l = 0, u = [], f = [], m = [], g = 0, _ = 0, v = 0;;) {
				var y = r();
				if (y == 65535) t--;
				else {
					var b = r();
					if (y == 65475) {
						c = n(), _ = r(), v = r(), g = n();
						for (var x = 0; x < g; x++) {
							var S = n(), C = n();
							if (n() != 0) throw `e`;
							o[S] = [
								x,
								C >> 4,
								C & 15
							];
						}
					} else if (y == 65476) for (var w = t + b - 2; t < w;) i(f);
					else if (y == 65498) {
						t++;
						for (var x = 0; x < g; x++) {
							var T = o[n()];
							m[T[0]] = f[n() >>> 4], u[T[0]] = T.slice(1);
						}
						s = n(), t += 2;
						break;
					} else y == 65501 ? l = r() : t += b - 2;
				}
			}
			var E = new (c > 8 ? Uint16Array : Uint8Array)(_ * v * g), D = {
				b: 0,
				f: 0,
				c: s == 8,
				a: t,
				data: e,
				d: e.length,
				e: l
			};
			if (D.c) p(E, v * g, D, m[0], _);
			else {
				for (var O = [], k = 0, A = 0, x = 0; x < g; x++) {
					var j = u[x], M = j[0], N = j[1];
					M > k && (k = M), N > A && (A = N), O.push(M * N);
				}
				if (k != 1 || A != 1) {
					if (g != 3 || O[1] != 1 || O[2] != 1 || k != 2 || A != 1 && A != 2) throw `e`;
					for (var P = [], F = 0, x = 0; x < g; x++) {
						for (var I = 0; I < O[x]; I++) P.push(m[x]);
						F += O[x];
					}
					var L = v / k, R = _ / A, z = L * R;
					d(E, L * F, D, P, F, R), h(E, s, L, R, F - 2, F, F, c);
					var B = new Uint16Array(z * O[0]);
					if (k == 2 && A == 2) {
						for (var x = 0; x < z; x++) B[4 * x] = E[6 * x], B[4 * x + 1] = E[6 * x + 1], B[4 * x + 2] = E[6 * x + 2], B[4 * x + 3] = E[6 * x + 3];
						h(B, s, L * 4, R, 0, 1, 1, c);
						for (var x = 0; x < z; x++) E[6 * x] = B[4 * x], E[6 * x + 1] = B[4 * x + 1], E[6 * x + 2] = B[4 * x + 2], E[6 * x + 3] = B[4 * x + 3];
					}
					if (k == 2 && A == 1) {
						for (var x = 0; x < z; x++) B[2 * x] = E[4 * x], B[2 * x + 1] = E[4 * x + 1];
						h(B, s, L * 2, R, 0, 1, 1, c);
						for (var x = 0; x < z; x++) E[4 * x] = B[2 * x], E[4 * x + 1] = B[2 * x + 1];
					}
					for (var V = E.slice(0), N = 0; N < _; N++) if (A == 2) for (var M = 0; M < v; M++) {
						var H = (N * v + M) * g, U = ((N >>> 1) * L + (M >>> 1)) * F, W = (N & 1) * 2 + (M & 1);
						E[H] = V[U + W], E[H + 1] = V[U + 4], E[H + 2] = V[U + 5];
					}
					else for (var M = 0; M < v; M++) {
						var H = (N * v + M) * g, U = (N * L + (M >>> 1)) * F, W = M & 1;
						E[H] = V[U + W], E[H + 1] = V[U + 2], E[H + 2] = V[U + 3];
					}
				} else if (d(E, v * g, D, m, g, _), l == 0) h(E, s, v, _, 0, g, g, c);
				else for (var G = Math.floor(l / v), N = 0; N < _; N += G) {
					var K = E.slice(N * v * g, (N + G) * v * g);
					h(K, s, v, G, 0, g, g, c), E.set(K, N * v * g);
				}
			}
			return E;
		}
		function h(e, t, n, r, i, a, o, s) {
			for (var c = n * o, l = i; l < a; l++) e[l] += 1 << s - 1;
			for (var u = o; u < c; u += o) for (var l = i; l < a; l++) e[u + l] += e[u + l - o];
			for (var d = 1; d < r; d++) {
				for (var f = d * c, l = i; l < a; l++) e[f + l] += e[f + l - c];
				for (var u = o; u < c; u += o) for (var l = i; l < a; l++) {
					var p = f + u + l, m = p - c, h = e[p - o], g = 0;
					if (t == 0) g = 0;
					else if (t == 1) g = h;
					else if (t == 2) g = e[m];
					else if (t == 3) g = e[m - o];
					else if (t == 4) g = h + (e[m] - e[m - o]);
					else if (t == 5) g = h + (e[m] - e[m - o] >>> 1);
					else if (t == 6) g = e[m] + (h - e[m - o] >>> 1);
					else if (t == 7) g = h + e[m] >>> 1;
					else throw t;
					e[p] += g;
				}
			}
		}
		return m;
	}(), function() {
		function t(t) {
			var n = e$2._binBE.readUshort, r = {
				b: n(t, 0),
				i: t[2],
				C: t[3],
				u: t[4],
				q: n(t, 5),
				k: n(t, 7),
				e: n(t, 9),
				l: n(t, 11),
				s: t[13],
				d: n(t, 14)
			};
			if (r.b != 18771 || r.i > 1 || r.q < 6 || r.q % 6 || r.e < 768 || r.e % 24 || r.l != 768 || r.k < r.l || r.k % r.l || r.k - r.e >= r.l || r.s > 16 || r.s != r.k / r.l || r.s != Math.ceil(r.e / r.l) || r.d != r.q / 6 || r.u != 12 && r.u != 14 && r.u != 16 || r.C != 16 && r.C != 0) throw `Invalid data`;
			if (r.i == 0) throw `Not implemented. We need this file!`;
			return r.h = r.C == 16, r.m = (r.h ? r.l * 2 / 3 : r.l >>> 1) | 0, r.A = r.m + 2, r.f = 64, r.g = (1 << r.u) - 1, r.n = 4 * r.u, r;
		}
		function n(t, n) {
			var r = Array(n.s), i = 4 * n.s, a = 16 + i;
			i & 12 && (a += 16 - (i & 12));
			for (var o = 0, s = 16; o < n.s; s += 4) {
				var c = e$2._binBE.readUint(t, s);
				r[o] = t.slice(a, a + c), r[o].j = 0, r[o].a = 0, a += c, o++;
			}
			if (a != t.length) throw `Invalid data`;
			return r;
		}
		function r(e, t) {
			for (var n = -t[4], r = 0; n <= t[4]; r++, n++) e[r] = n <= -t[3] ? -4 : n <= -t[2] ? -3 : n <= -t[1] ? -2 : n < -t[0] ? -1 : n <= t[0] ? 0 : n < t[1] ? 1 : n < t[2] ? 2 : n < t[3] ? 3 : 4;
		}
		function i(e, t, n) {
			var i = [
				t,
				3 * t + 18,
				5 * t + 67,
				7 * t + 276,
				n
			];
			e.o = t, e.w = (i[4] + 2 * t) / (2 * t + 1) + 1 | 0, e.v = Math.ceil(Math.log2(e.w)), e.t = 9, r(e.c, i);
		}
		function a(e) {
			var t = { c: new Int8Array(2 << e.u) };
			return i(t, 0, e.g), t;
		}
		function o(e) {
			for (var t = [
				[],
				[],
				[]
			], n = Math.max(2, e.w + 32 >>> 6), r = 0; r < 3; r++) for (var i = 0; i < 41; i++) t[r][i] = [n, 1];
			return t;
		}
		function s(e) {
			for (var t = -1, n = 0; !n; t++) n = e[e.j] >>> 7 - e.a & 1, e.a++, e.a &= 7, e.a || e.j++;
			return t;
		}
		function c(e, t) {
			var n = 0, r = 8 - e.a;
			if (e.j, e.a, t) {
				if (t >= r) do
					n <<= r, t -= r, n |= e[e.j] & (1 << r) - 1, e.j++, r = 8;
				while (t >= 8);
				t && (n <<= t, r -= t, n |= e[e.j] >>> r & (1 << t) - 1), e.a = 8 - r;
			}
			return n;
		}
		function l(e, t) {
			var n = 0;
			if (t < e) for (; n <= 14 && t << ++n < e;);
			return n;
		}
		function u(e, t, n, r, i, a, o, u) {
			u ??= 0;
			var d = a + 1, f = d % 2, p = 0, m, h, g = r[i], _ = r[i - 1], v = r[i - 2][d], y = _[d - 1], b = _[d], x = _[d + 1], S = g[d - 1], C = g[d + 1], w = Math.abs, T, E, D, O;
			if (f && (T = w(x - b), E = w(v - b), D = w(y - b)), f) {
				if (O = T > D && E < T ? v + y : T < D && E < D ? v + x : x + y, O = O + 2 * b >>> 2, u) {
					g[d] = O;
					return;
				}
				m = t.t * t.c[e.g + b - v] + t.c[e.g + y - b];
			} else O = b > y && b > x || b < y && b < x ? C + S + 2 * b >>> 2 : S + C >>> 1, m = t.t * t.c[e.g + b - y] + t.c[e.g + y - S];
			h = w(m);
			var k = s(n);
			if (k < e.n - t.v - 1) {
				var A = l(o[h][0], o[h][1]);
				p = c(n, A) + (k << A);
			} else p = c(n, t.v) + 1;
			p = p & 1 ? -1 - (p >>> 1) : p >>> 1, o[h][0] += w(p), o[h][1] == e.f && (o[h][0] >>>= 1, o[h][1] >>>= 1), o[h][1]++, O = m < 0 ? O - p : O + p, e.i && (O < 0 ? O += t.w : O > e.g && (O -= t.w)), g[d] = O >= 0 ? Math.min(O, e.g) : 0;
		}
		function d(e, t, n) {
			for (var r = e[0].length, i = t; i <= n; i++) e[i][0] = e[i - 1][1], e[i][r - 1] = e[i - 1][r - 2];
		}
		function f(e) {
			d(e, 7, 12), d(e, 2, 4), d(e, 15, 17);
		}
		function p(e, t, n, r, i, a, o, s, c, l, d, p, m) {
			for (var h = 0, g = 1, _ = i < 13 && i > 4; g < e.m;) h < e.m && (u(e, t, n, r, i, h, o[c], e.h && (_ && l || !_ && (d || (h & p) == m))), u(e, t, n, r, a, h, o[c], e.h && (!_ && l || _ && (d || (h & p) == m))), h += 2), h > 8 && (u(e, t, n, r, i, g, s[c]), u(e, t, n, r, a, g, s[c]), g += 2);
			f(r);
		}
		function m(e, t, n, r, i, a) {
			p(e, t, n, r, 2, 7, i, a, 0, 0, 1, 0, 8), p(e, t, n, r, 8, 15, i, a, 1, 0, 1, 0, 8), p(e, t, n, r, 3, 9, i, a, 2, 1, 0, 3, 0), p(e, t, n, r, 10, 16, i, a, 0, 0, 0, 3, 2), p(e, t, n, r, 4, 11, i, a, 1, 0, 0, 3, 2), p(e, t, n, r, 12, 17, i, a, 2, 1, 0, 3, 0);
		}
		function h(e, t, n, r, i, a) {
			var o = a.length, s = e.l;
			i + 1 == e.s && (s = e.e - i * e.l);
			for (var c = 6 * e.e * r + i * e.l, l = 0; l < 6; l++) {
				for (var u = 0; u < s; u++) {
					var d = a[l % o][u % o], f = d == 0 ? 2 + (l >>> 1) : d == 2 ? 15 + (l >>> 1) : 7 + l, p = e.h ? (u * 2 / 3 & 2147483646 | u % 3 & 1) + (u % 3 >>> 1) : u >>> 1;
					t[c + u] = n[f][p + 1];
				}
				c += e.e;
			}
		}
		e$2._decompressRAF = function(e, r) {
			var i = t(e), s = n(e, i), c = a(i), l = new Int16Array(i.e * i.q);
			r ??= i.h ? [
				[
					1,
					1,
					0,
					1,
					1,
					2
				],
				[
					1,
					1,
					2,
					1,
					1,
					0
				],
				[
					2,
					0,
					1,
					0,
					2,
					1
				],
				[
					1,
					1,
					2,
					1,
					1,
					0
				],
				[
					1,
					1,
					0,
					1,
					1,
					2
				],
				[
					0,
					2,
					1,
					2,
					0,
					1
				]
			] : [[0, 1], [3, 2]];
			for (var u = [
				[0, 3],
				[1, 4],
				[5, 11],
				[6, 12],
				[13, 16],
				[14, 17]
			], d = [], p = 0; p < 18; p++) d[p] = new Uint16Array(i.A);
			for (var g = 0; g < i.s; g++) {
				for (var _ = o(c), v = o(c), p = 0; p < 18; p++) for (var y = 0; y < i.A; y++) d[p][y] = 0;
				for (var b = 0; b < i.d; b++) {
					m(i, c, s[g], d, _, v);
					for (var p = 0; p < 6; p++) for (var y = 0; y < i.A; y++) d[u[p][0]][y] = d[u[p][1]][y];
					h(i, l, d, b, g, r);
					for (var p = 2; p < 18; p++) if ([
						5,
						6,
						13,
						14
					].indexOf(p) == -1) for (var y = 0; y < i.A; y++) d[p][y] = 0;
					f(d);
				}
			}
			return l;
		};
	}();
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/TIFFLoader.js
	var i$4 = class extends Wd {
		constructor(e) {
			super(e);
		}
		parse(e) {
			let i = e$2.decode(e);
			e$2.decodeImage(e, i[0]);
			let a = e$2.toRGBA8(i[0]);
			return {
				width: i[0].width,
				height: i[0].height,
				data: a,
				flipY: !0,
				magFilter: He$1,
				minFilter: Ge$1
			};
		}
	};
	// plugins/asset-browser/src/viewer/formats.ts
	/** What the viewer opens, by a file's extension, and the limits it holds files to. Pure: the tests read it in plain Node. */
	var MODELS = [
		"glb",
		"gltf",
		"fbx",
		"obj",
		"stl",
		"ply",
		"dae",
		"3ds",
		"3mf",
		"usdz",
		"vox",
		"prefab",
		"mat"
	];
	function extOf(name) {
		const file = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
		const dot = file.lastIndexOf(".");
		return dot < 0 ? "" : file.slice(dot + 1).toLowerCase();
	}
	var isModel = (ext) => MODELS.includes(ext);
	var LIMITS = {
		/** A model's file. Text formats become one string, which engines cap near 512 MB. */
		modelBytes: 2 ** 31 - 1,
		textBytes: 5e8,
		/** Unity's prefabs, and what they are made of. */
		unityBytes: 2e8,
		pictureBytes: 1e9,
		soundBytes: 4e8,
		/** Vertices in one model. */
		vertices: 6e7,
		/** Bytes a model's own compression may grow to. */
		unpacked: 2e9,
		/** Nodes a glTF may come to once shared ones are counted for each use. */
		nodes: 5e5,
		/** One side of a picture, and all of its pixels. */
		side: 32768,
		pixels: 15e7,
		/** Milliseconds until a file that is still being read is given up. */
		time: 18e4
	};
	/** A message meant for the person, as it is. */
	var ViewerError = class extends Error {
		name = "ViewerError";
		/** Files (`unity/project.ts`) without which it cannot be shown. */
		lacks;
		constructor(message, lacks = []) {
			super(message);
			this.lacks = lacks;
		}
	};
	/** What an error says is lacking. */
	var lacksOf = (error) => error instanceof ViewerError ? error.lacks : [];
	var tooLarge = () => new ViewerError("This file is too large to show.");
	var damaged = () => new ViewerError("This file is damaged or not what its name says.");
	function checkSize(width, height) {
		if (!(width > 0 && height > 0)) throw damaged();
		if (width > LIMITS.side || height > LIMITS.side || width * height > LIMITS.pixels) throw new ViewerError("This picture is too large to show.");
	}
	/** Any error as a sentence: a loader's own words mean nothing to the person. */
	function sentence(error) {
		if (error instanceof Error && error.name === "ViewerError") return error.message;
		const text = error instanceof Error ? error.message : String(error);
		if (/version not supported/i.test(text)) return "This FBX file is from a version too old to read (before 7.0).";
		if (error instanceof RangeError && /memory|allocation|array length|buffer/i.test(text)) return "This file is too large to show, or damaged.";
		return "This file could not be read. It may be damaged.";
	}
	// plugins/asset-browser/src/viewer/dds.ts
	var FOURCC = {
		DXT1: "bc1",
		DXT2: "bc2",
		DXT3: "bc2",
		DXT4: "bc3",
		DXT5: "bc3",
		ATI1: "bc4",
		BC4U: "bc4",
		BC4S: "bc4",
		ATI2: "bc5",
		BC5U: "bc5",
		BC5S: "bc5"
	};
	/** DXGI_FORMAT numbers: from the first of a family (typeless) to its last. */
	function dxgi(n) {
		if (n >= 70 && n <= 72) return "bc1";
		if (n >= 73 && n <= 75) return "bc2";
		if (n >= 76 && n <= 78) return "bc3";
		if (n >= 79 && n <= 81) return "bc4";
		if (n >= 82 && n <= 84) return "bc5";
		if (n === 95) return "bc6u";
		if (n === 96) return "bc6s";
		if (n >= 97 && n <= 99) return "bc7";
		if (n >= 27 && n <= 29) return {
			bits: 32,
			r: 255,
			g: 65280,
			b: 16711680,
			a: 4278190080
		};
		if (n === 87 || n === 90 || n === 91) return {
			bits: 32,
			r: 16711680,
			g: 65280,
			b: 255,
			a: 4278190080
		};
		if (n === 88 || n === 92 || n === 93) return {
			bits: 32,
			r: 16711680,
			g: 65280,
			b: 255,
			a: 0
		};
		if (n === 61) return {
			bits: 8,
			r: 255,
			g: 255,
			b: 255,
			a: 0
		};
		return null;
	}
	function decodeDds(buffer) {
		const view = new DataView(buffer);
		if (buffer.byteLength < 128 || view.getUint32(0, true) !== 542327876) throw damaged();
		const height = view.getUint32(12, true);
		const width = view.getUint32(16, true);
		checkSize(width, height);
		const flags = view.getUint32(80, true);
		const four = String.fromCharCode(...new Uint8Array(buffer, 84, 4));
		let at = view.getUint32(4, true) + 4;
		let layout;
		if (flags & 4) {
			if (four === "DX10") {
				layout = dxgi(view.getUint32(at, true));
				at += 20;
			} else layout = FOURCC[four] ?? null;
		} else {
			const [bits, r, g, b, a] = [
				88,
				92,
				96,
				100,
				104
			].map((p) => view.getUint32(p, true));
			layout = {
				bits,
				r,
				g,
				b,
				a: flags & 3 ? a : 0
			};
			if (flags & 131072) {
				layout.g = r;
				layout.b = r;
			}
			if (flags & 2) layout = {
				bits,
				r: 0,
				g: 0,
				b: 0,
				a: a || 255
			};
		}
		if (!layout) throw new ViewerError("This DDS file's format can't be shown.");
		if (typeof layout === "object") return uncompressed(new Uint8Array(buffer, at), width, height, layout);
		const size = layout === "bc1" || layout === "bc4" ? 8 : 16;
		const length = Math.ceil(width / 4) * Math.ceil(height / 4) * size;
		if (at + length > buffer.byteLength) throw damaged();
		const blocks = new Uint8Array(buffer, at, length);
		if (layout === "bc6u" || layout === "bc6s" || layout === "bc7") return {
			width,
			height,
			blocks: blocks.slice(),
			format: layout
		};
		return {
			width,
			height,
			data: unblock(blocks, width, height, layout)
		};
	}
	function uncompressed(from, width, height, m) {
		const size = m.bits / 8;
		if (![
			1,
			2,
			3,
			4
		].includes(size)) throw new ViewerError("This DDS file's format can't be shown.");
		if (width * height * size > from.length) throw damaged();
		const channel = (mask) => {
			const shift = mask ? 31 - Math.clz32(mask & -mask) : 0;
			return {
				shift,
				max: mask ? mask >>> shift : 0
			};
		};
		const parts = [
			m.r,
			m.g,
			m.b,
			m.a
		].map(channel);
		const data = new Uint8ClampedArray(width * height * 4);
		for (let i = 0, p = 0; i < data.length; i += 4, p += size) {
			let v = 0;
			for (let k = 0; k < size; k++) v |= from[p + k] << 8 * k;
			for (let c = 0; c < 4; c++) {
				const { shift, max } = parts[c];
				data[i + c] = max ? ((v >>> shift & max) >>> 0) * 255 / max : c === 3 ? 255 : 0;
			}
		}
		return {
			width,
			height,
			data
		};
	}
	var wide = (v, bits) => Math.round(v * 255 / ((1 << bits) - 1));
	/** The two colours of a block and the ones between them, as 16 bytes RGBA. */
	function colours(b, p, out, cutout) {
		const c0 = b[p] | b[p + 1] << 8;
		const c1 = b[p + 2] | b[p + 3] << 8;
		for (const [i, c] of [c0, c1].entries()) {
			out[i * 4] = wide(c >> 11, 5);
			out[i * 4 + 1] = wide(c >> 5 & 63, 6);
			out[i * 4 + 2] = wide(c & 31, 5);
			out[i * 4 + 3] = 255;
		}
		const four = !cutout || c0 > c1;
		for (let k = 0; k < 3; k++) {
			const x = out[k], y = out[4 + k];
			out[8 + k] = four ? (2 * x + y) / 3 : (x + y) / 2;
			out[12 + k] = four ? (x + 2 * y) / 3 : 0;
		}
		out[11] = 255;
		out[15] = four ? 255 : 0;
	}
	/** One channel of a block (BC3's alpha, BC4, BC5): two values and those between them. */
	function ramp(b, p, out) {
		const a = b[p], z = b[p + 1];
		const steps = [a, z];
		if (a > z) for (let i = 1; i < 7; i++) steps.push(((7 - i) * a + i * z) / 7);
		else {
			for (let i = 1; i < 5; i++) steps.push(((5 - i) * a + i * z) / 5);
			steps.push(0, 255);
		}
		const low = b[p + 2] | b[p + 3] << 8 | b[p + 4] << 16;
		const high = b[p + 5] | b[p + 6] << 8 | b[p + 7] << 16;
		for (let i = 0; i < 16; i++) out[i] = steps[(i < 8 ? low : high) >> 3 * (i & 7) & 7];
	}
	function unblock(b, width, height, code) {
		const data = new Uint8ClampedArray(width * height * 4);
		const size = code === "bc1" || code === "bc4" ? 8 : 16;
		const colour = /* @__PURE__ */ new Uint8Array(16);
		const one = (/* @__PURE__ */ new Uint8Array(16)).fill(255);
		const two = /* @__PURE__ */ new Uint8Array(16);
		let p = 0;
		for (let by = 0; by < height; by += 4) for (let bx = 0; bx < width; bx += 4, p += size) {
			let bits = 0;
			if (code === "bc4") ramp(b, p, one);
			else if (code === "bc5") {
				ramp(b, p, one);
				ramp(b, p + 8, two);
			} else {
				const at = p + size - 8;
				colours(b, at, colour, code === "bc1");
				bits = b[at + 4] | b[at + 5] << 8 | b[at + 6] << 16 | b[at + 7] << 24;
				if (code === "bc3") ramp(b, p, one);
				else if (code === "bc2") for (let i = 0; i < 16; i++) one[i] = (b[p + (i >> 1)] >> 4 * (i & 1) & 15) * 17;
			}
			for (let i = 0; i < 16; i++) {
				const x = bx + (i & 3), y = by + (i >> 2);
				if (x >= width || y >= height) continue;
				const o = (y * width + x) * 4;
				if (code === "bc4") {
					data[o] = data[o + 1] = data[o + 2] = one[i];
					data[o + 3] = 255;
				} else if (code === "bc5") {
					const nx = one[i] / 127.5 - 1, ny = two[i] / 127.5 - 1;
					data[o] = one[i];
					data[o + 1] = two[i];
					data[o + 2] = (Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) + 1) * 127.5;
					data[o + 3] = 255;
				} else {
					const c = (bits >>> 2 * i & 3) * 4;
					data[o] = colour[c];
					data[o + 1] = colour[c + 1];
					data[o + 2] = colour[c + 2];
					data[o + 3] = code === "bc1" ? colour[c + 3] : one[i];
				}
			}
		}
		return data;
	}
	// plugins/asset-browser/src/viewer/psd.ts
	var GREY = 1;
	var INDEXED = 2;
	var RGB = 3;
	var CMYK = 4;
	var DUOTONE = 8;
	function decodePsd(buffer) {
		const view = new DataView(buffer);
		const bytes = new Uint8Array(buffer);
		if (buffer.byteLength < 40 || view.getUint32(0) !== 943870035) throw damaged();
		const large = view.getUint16(4) === 2;
		const channels = view.getUint16(12);
		const height = view.getUint32(14);
		const width = view.getUint32(18);
		const depth = view.getUint16(22);
		const mode = view.getUint16(24);
		checkSize(width, height);
		if (channels < 1 || channels > 56) throw damaged();
		if (depth !== 8 && depth !== 16) throw new ViewerError(`Photoshop files with ${depth} bits per channel can't be shown.`);
		const inks = mode === GREY || mode === DUOTONE || mode === INDEXED ? 1 : mode === RGB ? 3 : mode === CMYK ? 4 : 0;
		if (!inks || channels < inks) throw new ViewerError("This Photoshop file's colour mode can't be shown.");
		const palette = bytes.subarray(30, 30 + view.getUint32(26));
		let at = 30 + view.getUint32(26);
		at += 4 + view.getUint32(at);
		const wide = (p) => large ? Number(view.getBigUint64(p)) : view.getUint32(p);
		const word = large ? 8 : 4;
		const layers = wide(at);
		const clear = channels > inks && layers >= word + 2 && wide(at + word) >= 2 && view.getInt16(at + word * 2) < 0;
		at += word + layers;
		const packing = view.getUint16(at);
		at += 2;
		if (packing > 1) throw new ViewerError("This Photoshop file's compression can't be read.");
		const step = depth / 8;
		const row = width * step;
		const planes = [];
		const used = inks + (clear ? 1 : 0);
		let sizes = 0;
		if (packing === 1) {
			sizes = at;
			at += channels * height * (large ? 4 : 2);
		}
		const line = new Uint8Array(row);
		for (let c = 0; c < used; c++) {
			const plane = new Uint8Array(width * height);
			for (let y = 0; y < height; y++) {
				if (packing === 0) {
					const from = at + (c * height + y) * row;
					if (from + row > bytes.length) throw damaged();
					for (let x = 0; x < width; x++) plane[y * width + x] = bytes[from + x * step];
					continue;
				}
				const entry = c * height + y;
				const length = large ? view.getUint32(sizes + entry * 4) : view.getUint16(sizes + entry * 2);
				if (at + length > bytes.length) throw damaged();
				unpackBits(bytes, at, at + length, line);
				at += length;
				if (step === 1) plane.set(line, y * width);
				else for (let x = 0; x < width; x++) plane[y * width + x] = line[x * 2];
			}
			planes.push(plane);
		}
		const data = new Uint8ClampedArray(width * height * 4);
		const [a, b, c, d] = planes;
		const alpha = clear ? planes[inks] : null;
		for (let i = 0, o = 0; i < a.length; i++, o += 4) {
			const v = a[i];
			if (mode === RGB) {
				data[o] = v;
				data[o + 1] = b[i];
				data[o + 2] = c[i];
			} else if (mode === CMYK) {
				const k = d[i] / 255;
				data[o] = v * k;
				data[o + 1] = b[i] * k;
				data[o + 2] = c[i] * k;
			} else if (mode === INDEXED) {
				data[o] = palette[v] ?? 0;
				data[o + 1] = palette[256 + v] ?? 0;
				data[o + 2] = palette[512 + v] ?? 0;
			} else data[o] = data[o + 1] = data[o + 2] = v;
			const see = alpha ? alpha[i] : 255;
			data[o + 3] = see;
			if (see > 0 && see < 255) for (let k = o; k < o + 3; k++) data[k] = (data[k] - 255 + see) * 255 / see;
		}
		return {
			width,
			height,
			data
		};
	}
	/** Fills `out`; what the data leaves open stays 0. */
	function unpackBits(from, at, end, out) {
		let o = 0;
		out.fill(0);
		while (at < end && o < out.length) {
			const n = from[at++];
			if (n < 128) {
				const count = Math.min(n + 1, out.length - o, end - at);
				for (let i = 0; i < count; i++) out[o + i] = from[at + i];
				o += count;
				at += n + 1;
			} else if (n > 128) {
				const count = Math.min(257 - n, out.length - o);
				out.fill(from[at++] ?? 0, o, o + count);
				o += count;
			}
		}
	}
	// plugins/asset-browser/src/viewer/sniff.ts
	var text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
	/** Width and height as the header of a format that is decoded here says them, checked before anything is made that big. */
	function declaredSize(ext, buffer) {
		const v = new DataView(buffer);
		const b = new Uint8Array(buffer);
		try {
			if (ext === "tga") return {
				width: v.getUint16(12, true),
				height: v.getUint16(14, true)
			};
			if (ext === "ktx2") return {
				width: v.getUint32(20, true),
				height: Math.max(1, v.getUint32(24, true))
			};
			if (ext === "hdr") {
				const m = /[-+]Y\s+(\d+)\s+[-+]X\s+(\d+)/.exec(text(b, 0, Math.min(b.length, 4096)));
				return m ? {
					width: Number(m[2]),
					height: Number(m[1])
				} : null;
			}
			if (ext === "exr") {
				const at = text(b, 0, Math.min(b.length, 8192)).indexOf("dataWindow\0box2i\0");
				if (at < 0) return null;
				const [x0, y0, x1, y1] = [
					21,
					25,
					29,
					33
				].map((p) => v.getInt32(at + p, true));
				return {
					width: x1 - x0 + 1,
					height: y1 - y0 + 1
				};
			}
			if (ext === "tif" || ext === "tiff") {
				const little = v.getUint16(0) === 18761;
				const dir = v.getUint32(4, little);
				const out = {
					width: 0,
					height: 0
				};
				for (let i = 0, n = v.getUint16(dir, little); i < n; i++) {
					const at = dir + 2 + i * 12;
					const tag = v.getUint16(at, little);
					const value = v.getUint16(at + 2, little) === 3 ? v.getUint16(at + 8, little) : v.getUint32(at + 8, little);
					if (tag === 256) out.width = value;
					if (tag === 257) out.height = value;
				}
				return out.width && out.height ? out : null;
			}
		} catch {}
		return null;
	}
	/** Bytes a zip's entries unpack to, as its directory says; the unpacker trusts the same numbers. */
	function zipTotal(buffer) {
		const v = new DataView(buffer);
		const last = Math.max(0, buffer.byteLength - 65557);
		for (let end = buffer.byteLength - 22; end >= last; end--) {
			if (v.getUint32(end, true) !== 101010256) continue;
			let total = 0;
			let at = v.getUint32(end + 16, true);
			for (let i = v.getUint16(end + 10, true); i > 0 && at + 46 <= buffer.byteLength && v.getUint32(at, true) === 33639248; i--) {
				total += v.getUint32(at + 24, true);
				at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
			}
			return total;
		}
		return 0;
	}
	// plugins/asset-browser/src/viewer/decode.ts
	/** Pictures browsers cannot show, as plain pixels. Needs no DOM: it runs in the worker, and here when there is none. */
	/** Top row first. */
	function decodePicture(ext, buffer) {
		const size = declaredSize(ext, buffer);
		if (size) checkSize(size.width, size.height);
		switch (ext) {
			case "psd":
			case "psb": return decodePsd(buffer);
			case "dds": return decodeDds(buffer);
			case "tga": return plain$2(new n$3().parse(buffer));
			case "tif":
			case "tiff":
				if (!size) throw damaged();
				return plain$2(new i$4().parse(buffer));
			case "exr": return tone(new u$2().setDataType($e$1).parse(buffer));
			case "hdr": return tone(new o$3().setDataType($e$1).parse(buffer));
		}
		throw damaged();
	}
	function plain$2(raw) {
		const { width, height, data } = raw ?? {};
		if (!width || !height || !data || data.length < width * height * 4) throw damaged();
		return {
			width,
			height,
			data: new Uint8ClampedArray(data)
		};
	}
	var SRGB = Uint8Array.from({ length: 4097 }, (_, i) => {
		const v = i / 4096;
		return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055));
	});
	/** Light as it was measured, as colours of a screen: Khronos' neutral curve, the same the model view uses. */
	function tone(raw) {
		const { width, height, data } = raw ?? {};
		if (!width || !height || !data) throw damaged();
		const channels = data.length / (width * height);
		if (channels !== 4 && channels !== 1) throw damaged();
		const out = new Uint8ClampedArray(width * height * 4);
		const at = (v) => v > 0 ? Math.min(v, 65504) : 0;
		const byte = (v) => SRGB[Math.min(4096, Math.max(0, Math.round(v * 4096)))];
		for (let y = 0; y < height; y++) {
			let p = (raw.flipY ? y : height - 1 - y) * width * channels;
			let o = y * width * 4;
			for (let x = 0; x < width; x++, p += channels, o += 4) {
				let r = at(data[p]);
				let g = channels === 1 ? r : at(data[p + 1]);
				let b = channels === 1 ? r : at(data[p + 2]);
				const low = Math.min(r, g, b);
				const offset = low < .08 ? low - 6.25 * low * low : .04;
				r -= offset;
				g -= offset;
				b -= offset;
				const peak = Math.max(r, g, b);
				if (peak > .76) {
					const d = .24;
					const next = 1 - d * d / (peak + d - .76);
					const k = next / peak;
					const mix = 1 - 1 / (.15 * (peak - next) + 1);
					r = r * k * (1 - mix) + next * mix;
					g = g * k * (1 - mix) + next * mix;
					b = b * k * (1 - mix) + next * mix;
				}
				out[o] = byte(r);
				out[o + 1] = byte(g);
				out[o + 2] = byte(b);
				out[o + 3] = channels === 1 ? 255 : Math.round(Math.min(1, at(data[p + 3])) * 255);
			}
		}
		return {
			width,
			height,
			data: out
		};
	}
	// plugins/asset-browser/src/viewer/pixels.ts
	function opaque(data) {
		for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
		return true;
	}
	/** At most `side` along either edge, each pixel the average of those it stands for; alpha counts as weight. */
	function shrink(from, side) {
		const by = Math.ceil(Math.max(from.width, from.height) / side);
		if (by <= 1) return from;
		const width = Math.max(1, Math.floor(from.width / by));
		const height = Math.max(1, Math.floor(from.height / by));
		const data = new Uint8ClampedArray(width * height * 4);
		const spanX = Math.min(by, from.width), spanY = Math.min(by, from.height);
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
			let r = 0, g = 0, b = 0, a = 0;
			for (let v = 0; v < spanY; v++) {
				let p = ((y * by + v) * from.width + x * by) * 4;
				for (let u = 0; u < spanX; u++, p += 4) {
					const w = from.data[p + 3];
					r += from.data[p] * w;
					g += from.data[p + 1] * w;
					b += from.data[p + 2] * w;
					a += w;
				}
			}
			const o = (y * width + x) * 4;
			if (a) {
				data[o] = r / a;
				data[o + 1] = g / a;
				data[o + 2] = b / a;
			}
			data[o + 3] = a / (spanX * spanY);
		}
		return {
			width,
			height,
			data
		};
	}
	// plugins/asset-browser/src/viewer/refs.ts
	/**
	* Loaders name the pictures they want; here they only write the name down. The pictures are fetched later, through
	* `neighbour` alone, so a model file never reaches the network and parsing needs no `document`.
	*
	* Importing this changes three's `ImageLoader` and `DataTextureLoader` for this bundle, which has no other use for them.
	*/
	var isRef = (image) => typeof image?.ref === "string";
	Hd.prototype.load = function(url, onLoad) {
		const image = { ref: String((this.path ?? "") + url) };
		onLoad?.(image);
		return image;
	};
	Wd.prototype.load = function(url) {
		return new z$4({ ref: String((this.path ?? "") + url) });
	};
	var EMBEDDED = "blob:in-file/";
	/** Runs `parse`, keeping the pictures it unpacks from the file: loaders make object URLs of them that nobody frees. */
	function collectBlobs(blobs, parse) {
		const own = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
		URL.createObjectURL = (object) => {
			const url = EMBEDDED + blobs.size;
			blobs.set(url, object);
			return url;
		};
		try {
			return parse();
		} finally {
			if (own) Object.defineProperty(URL, "createObjectURL", own);
		}
	}
	// plugins/asset-browser/src/viewer/pack.ts
	var texturesOf = (material) => Object.entries(material).filter((e) => e[1]?.isTexture === true);
	var materialsOf = (node) => {
		const material = node.material;
		return Array.isArray(material) ? material : material ? [material] : [];
	};
	function packModel(parsed) {
		const { root, clips } = parsed;
		const buffers = /* @__PURE__ */ new Set();
		const keep = (array) => {
			if (ArrayBuffer.isView(array) && array.buffer instanceof ArrayBuffer) buffers.add(array.buffer);
			return array;
		};
		const attribute = (from) => {
			const a = from.isInterleavedBufferAttribute ? from.clone() : from;
			return {
				array: keep(a.array),
				size: a.itemSize,
				normalized: a.normalized,
				name: a.name,
				gpuType: a.gpuType
			};
		};
		const geometries = [];
		const images = {};
		const meta = {
			geometries: {},
			materials: {},
			textures: {},
			images: {},
			shapes: {},
			skeletons: {},
			animations: {},
			nodes: {}
		};
		root.updateMatrixWorld(true);
		root.traverse((node) => {
			node.userData = {};
			node.animations = [];
			const geometry = node.geometry;
			if (geometry && !meta.geometries[geometry.uuid]) {
				meta.geometries[geometry.uuid] = {};
				geometries.push({
					uuid: geometry.uuid,
					name: geometry.name,
					index: geometry.index && attribute(geometry.index),
					attributes: Object.fromEntries(Object.entries(geometry.attributes).map(([k, a]) => [k, attribute(a)])),
					morphs: Object.fromEntries(Object.entries(geometry.morphAttributes).map(([k, l]) => [k, l.map((a) => attribute(a))])),
					relative: geometry.morphTargetsRelative,
					groups: geometry.groups,
					range: { ...geometry.drawRange },
					box: geometry.boundingBox && [...geometry.boundingBox.min.toArray(), ...geometry.boundingBox.max.toArray()],
					sphere: geometry.boundingSphere && [...geometry.boundingSphere.center.toArray(), geometry.boundingSphere.radius]
				});
			}
			for (const material of materialsOf(node)) {
				material.userData = material.userData.unity ? { unity: material.userData.unity } : {};
				for (const [, texture] of texturesOf(material)) {
					texture.userData = {};
					const image = texture.source.data;
					if (isRef(image)) images[texture.source.uuid] = image.ref;
					if (!image || isRef(image)) meta.images[texture.source.uuid] = { uuid: texture.source.uuid };
				}
			}
		});
		const { object } = root.toJSON(meta);
		return {
			model: {
				object,
				geometries,
				materials: Object.values(meta.materials),
				textures: Object.values(meta.textures),
				images,
				skeletons: Object.values(meta.skeletons),
				clips: clips.map((clip) => ({
					name: clip.name,
					duration: clip.duration,
					blendMode: clip.blendMode,
					tracks: clip.tracks.map((t) => ({
						name: t.name,
						type: t.ValueTypeName,
						times: keep(t.times),
						values: keep(t.values),
						mode: t.getInterpolation()
					}))
				})),
				blobs: parsed.blobs,
				paths: parsed.paths,
				missing: parsed.missing
			},
			transfer: [...buffers]
		};
	}
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js
	function g$4(e, n = !1) {
		let r = e[0].index !== null, i = new Set(Object.keys(e[0].attributes)), a = new Set(Object.keys(e[0].morphAttributes)), o = {}, s = {}, c = e[0].morphTargetsRelative, l = new J$3();
		l.morphTargetsRelative = c;
		let u = 0;
		for (let t = 0; t < e.length; ++t) {
			let d = e[t], f = 0, p = 0;
			if (r !== (d.index !== null)) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them.`), null;
			for (let e in d.attributes) {
				if (!i.has(e)) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. All geometries must have compatible attributes; make sure "` + e + `" attribute exists among all geometries, or in none of them.`), null;
				o[e] === void 0 && (o[e] = []), o[e].push(d.attributes[e]), f++;
			}
			if (f !== i.size) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. Make sure all geometries have the same number of attributes.`), null;
			if (c !== d.morphTargetsRelative) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. .morphTargetsRelative must be consistent throughout all geometries.`), null;
			for (let n in d.morphAttributes) {
				if (!a.has(n)) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `.  .morphAttributes must be consistent throughout all geometries.`), null;
				if (d.morphAttributes[n].length !== e[0].morphAttributes[n].length) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. All geometries must have the same number of morph targets for the "` + n + `" morph attribute.`), null;
				s[n] === void 0 && (s[n] = []), s[n].push(d.morphAttributes[n]), p++;
			}
			if (p !== a.size) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. Make sure all geometries have the same number of morph attributes.`), null;
			if (n) {
				let e;
				if (r) e = d.index.count;
				else if (d.attributes.position !== void 0) e = d.attributes.position.count;
				else return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index ` + t + `. The geometry must have either an index or a position attribute`), null;
				l.addGroup(u, e, t), u += e;
			}
		}
		if (r) {
			let t = 0, n = [];
			for (let r = 0; r < e.length; ++r) {
				let i = e[r].index;
				for (let e = 0; e < i.count; ++e) n.push(i.getX(e) + t);
				t += e[r].attributes.position.count;
			}
			l.setIndex(n);
		}
		for (let e in o) {
			let t = _$3(o[e]);
			if (!t) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the ` + e + ` attribute.`), null;
			l.setAttribute(e, t);
		}
		for (let e in s) {
			let t = s[e][0].length;
			if (t !== 0) {
				l.morphAttributes = l.morphAttributes || {}, l.morphAttributes[e] = [];
				for (let n = 0; n < t; ++n) {
					let t = [];
					for (let r = 0; r < s[e].length; ++r) t.push(s[e][r][n]);
					let r = _$3(t);
					if (!r) return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the ` + e + ` morphAttribute.`), null;
					l.morphAttributes[e].push(r);
				}
			}
		}
		return l;
	}
	function _$3(t) {
		let n, i, a, o = -1, s = 0;
		for (let e = 0; e < t.length; ++e) {
			let c = t[e];
			if (n === void 0 && (n = c.array.constructor), n !== c.array.constructor) return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes.`), null;
			if (i === void 0 && (i = c.itemSize), i !== c.itemSize) return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes.`), null;
			if (a === void 0 && (a = c.normalized), a !== c.normalized) return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes.`), null;
			let l = c.isInterleavedBufferAttribute ? $e$1 : c.gpuType;
			if (o === -1 && (o = l), o !== l) return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes.`), null;
			s += c.count * i;
		}
		let c = new n(s), l = new G$3(c, i, a), u = 0;
		for (let e = 0; e < t.length; ++e) {
			let n = t[e];
			if (n.isInterleavedBufferAttribute) {
				let e = u / i;
				for (let t = 0, r = n.count; t < r; t++) for (let r = 0; r < i; r++) {
					let i = n.getComponent(t, r);
					l.setComponent(t + e, r, i);
				}
			} else c.set(n.array, u);
			u += n.count * i;
		}
		return o !== void 0 && (l.gpuType = o), l;
	}
	new Int32Array((/* @__PURE__ */ new Float64Array(1)).buffer);
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/3MFLoader.js
	var w$2 = Sn;
	var T$2 = `http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02`;
	var E$3 = `http://schemas.microsoft.com/3dmanufacturing/beamlattice/balls/2020/07`;
	var D$3 = class extends Fd {
		constructor(e) {
			super(e), this.availableExtensions = [];
		}
		load(e, t, n, r) {
			let i = this, o = new Rd(i.manager);
			o.setPriority(i.priority), o.setCache(i.cache), o.setPath(i.path), o.setResponseType(`arraybuffer`), o.setRequestHeader(i.requestHeader), o.setWithCredentials(i.withCredentials), o.load(e, function(n) {
				try {
					t(i.parse(n));
				} catch (t) {
					r ? r(t) : console.error(t), i.manager.itemError(e);
				}
			}, n, r);
		}
		parse(a) {
			let b = this, D = new Gd(this.manager);
			D.setPriority(this.priority), D.setCache(this.cache);
			function O(e) {
				let t = null, n = null, r, i, a = [], o = [], s, c = {}, l = {}, u = {}, d = new TextDecoder();
				try {
					t = unzipSync(new Uint8Array(e));
				} catch (e) {
					if (e instanceof ReferenceError) return console.error(`THREE.3MFLoader: fflate missing and file is compressed.`), null;
				}
				let f = null;
				for (n in t) n.match(/\_rels\/.rels$/) ? r = n : n.match(/3D\/_rels\/.*\.model\.rels$/) ? i = n : n.match(/^3D\/[^\/]*\.model$/) ? f = n : n.match(/^3D\/.*\/[^\/]*\.model$/) ? a.push(n) : n.match(/^3D\/Textures?\/.*/) && o.push(n);
				if (a.push(f), r === void 0) throw Error("THREE.ThreeMFLoader: Cannot find relationship file `rels` in 3MF archive.");
				let p = t[r], m = k(d.decode(p));
				if (i) {
					let e = t[i];
					s = k(d.decode(e));
				}
				for (let e = 0; e < a.length; e++) {
					let n = a[e], r = t[n], i = d.decode(r), o = new DOMParser().parseFromString(i, `application/xml`);
					o.documentElement.nodeName.toLowerCase() !== `model` && console.error(`THREE.3MFLoader: Error loading 3MF - no 3MF document found: `, n);
					let s = o.querySelector(`model`), l = {};
					for (let e = 0; e < s.attributes.length; e++) {
						let t = s.attributes[e];
						t.name.match(/^xmlns:(.+)$/) && (l[t.value] = RegExp.$1);
					}
					let u = W(s);
					u.xml = s, 0 < Object.keys(l).length && (u.extensions = l), c[n] = u;
				}
				for (let e = 0; e < o.length; e++) {
					let n = o[e];
					u[n] = t[n].buffer;
				}
				return {
					rels: m,
					modelRels: s,
					model: c,
					printTicket: l,
					texture: u
				};
			}
			function k(e) {
				let t = [], n = new DOMParser().parseFromString(e, `application/xml`).querySelectorAll(`Relationship`);
				for (let e = 0; e < n.length; e++) {
					let r = n[e], i = {
						target: r.getAttribute(`Target`),
						id: r.getAttribute(`Id`),
						type: r.getAttribute(`Type`)
					};
					t.push(i);
				}
				return t;
			}
			function A(e) {
				let t = {};
				for (let n = 0; n < e.length; n++) {
					let r = e[n], i = r.getAttribute(`name`);
					0 <= [
						`Title`,
						`Designer`,
						`Description`,
						`Copyright`,
						`LicenseTerms`,
						`Rating`,
						`CreationDate`,
						`ModificationDate`
					].indexOf(i) && (t[i] = r.textContent);
				}
				return t;
			}
			function te(e) {
				let t = {
					id: e.getAttribute(`id`),
					basematerials: []
				}, n = e.querySelectorAll(`base`);
				for (let e = 0; e < n.length; e++) {
					let r = n[e], i = F(r);
					i.index = e, t.basematerials.push(i);
				}
				return t;
			}
			function ne(e) {
				return {
					id: e.getAttribute(`id`),
					path: e.getAttribute(`path`),
					contenttype: e.getAttribute(`contenttype`),
					tilestyleu: e.getAttribute(`tilestyleu`),
					tilestylev: e.getAttribute(`tilestylev`),
					filter: e.getAttribute(`filter`)
				};
			}
			function re(e) {
				let t = {
					id: e.getAttribute(`id`),
					texid: e.getAttribute(`texid`),
					displaypropertiesid: e.getAttribute(`displaypropertiesid`)
				}, n = e.querySelectorAll(`tex2coord`), r = [];
				for (let e = 0; e < n.length; e++) {
					let t = n[e], i = t.getAttribute(`u`), a = t.getAttribute(`v`);
					r.push(parseFloat(i), parseFloat(a));
				}
				return t.uvs = new Float32Array(r), t;
			}
			function j(e) {
				let t = {
					id: e.getAttribute(`id`),
					displaypropertiesid: e.getAttribute(`displaypropertiesid`)
				}, n = e.querySelectorAll(`color`), i = [], a = new U$3();
				for (let e = 0; e < n.length; e++) {
					let t = n[e].getAttribute(`color`);
					a.setStyle(t.substring(0, 7), w$2), i.push(a.r, a.g, a.b);
				}
				return t.colors = new Float32Array(i), t;
			}
			function M(e) {
				let t = e.children, n = {};
				for (let e = 0; e < t.length; e++) {
					let r = { type: t[e].nodeName.substring(2) };
					for (let n = 0; n < t[e].attributes.length; n++) {
						let i = t[e].attributes[n];
						i.specified && (r[i.name] = i.value);
					}
					n[t[e].getAttribute(`identifier`)] = r;
				}
				return n;
			}
			function N(e) {
				let t = {
					id: e.getAttribute(`id`),
					displayname: e.getAttribute(`displayname`)
				}, n = e.children, r = {};
				for (let e = 0; e < n.length; e++) {
					let t = n[e];
					if (t.nodeName === `i:in` || t.nodeName === `i:out`) r[t.nodeName === `i:in` ? `inputs` : `outputs`] = M(t);
					else {
						let e = t.children, n = {
							op: t.nodeName.substring(2),
							identifier: t.getAttribute(`identifier`)
						};
						for (let t = 0; t < e.length; t++) n[e[t].nodeName.substring(2)] = M(e[t]);
						r[n.identifier] = n;
					}
				}
				return t.operations = r, t;
			}
			function P(e) {
				let t = { id: e.getAttribute(`id`) }, n = e.querySelectorAll(`pbmetallic`), r = [];
				for (let e = 0; e < n.length; e++) {
					let t = n[e];
					r.push({
						name: t.getAttribute(`name`),
						metallicness: parseFloat(t.getAttribute(`metallicness`)),
						roughness: parseFloat(t.getAttribute(`roughness`))
					});
				}
				return t.data = r, t;
			}
			function F(e) {
				let t = {};
				return t.name = e.getAttribute(`name`), t.displaycolor = e.getAttribute(`displaycolor`), t.displaypropertiesid = e.getAttribute(`displaypropertiesid`), t;
			}
			function I(e) {
				let t = {}, n = [], r = e.querySelectorAll(`vertices vertex`);
				for (let e = 0; e < r.length; e++) {
					let t = r[e], i = t.getAttribute(`x`), a = t.getAttribute(`y`), o = t.getAttribute(`z`);
					n.push(parseFloat(i), parseFloat(a), parseFloat(o));
				}
				t.vertices = new Float32Array(n);
				let i = [], a = [], o = e.querySelectorAll(`triangles triangle`);
				for (let e = 0; e < o.length; e++) {
					let t = o[e], n = t.getAttribute(`v1`), r = t.getAttribute(`v2`), s = t.getAttribute(`v3`), c = t.getAttribute(`p1`), l = t.getAttribute(`p2`), u = t.getAttribute(`p3`), d = t.getAttribute(`pid`), f = {};
					f.v1 = parseInt(n, 10), f.v2 = parseInt(r, 10), f.v3 = parseInt(s, 10), a.push(f.v1, f.v2, f.v3), c && (f.p1 = parseInt(c, 10)), l && (f.p2 = parseInt(l, 10)), u && (f.p3 = parseInt(u, 10)), d && (f.pid = d), 0 < Object.keys(f).length && i.push(f);
				}
				t.triangleProperties = i, t.triangles = new Uint32Array(a);
				let s = e.getElementsByTagNameNS(T$2, `beamlattice`)[0];
				return s !== void 0 && (t.beamlattice = L(s)), t;
			}
			function L(e) {
				let t = {
					radius: parseFloat(e.getAttribute(`radius`)),
					minLength: parseFloat(e.getAttribute(`minlength`)),
					cap: e.getAttribute(`cap`) || `sphere`,
					ballMode: e.getAttributeNS(E$3, `ballmode`) || `none`,
					ballRadius: parseFloat(e.getAttributeNS(E$3, `ballradius`)),
					beams: [],
					balls: []
				}, n = e.getAttribute(`clippingmode`) || e.getAttribute(`clipping`);
				n !== null && n !== `none` && console.warn(`THREE.3MFLoader: Beam lattice clipping is not supported. The lattice is rendered unclipped.`);
				let r = e.getElementsByTagNameNS(T$2, `beam`);
				for (let e = 0; e < r.length; e++) {
					let n = r[e], i = {
						v1: parseInt(n.getAttribute(`v1`), 10),
						v2: parseInt(n.getAttribute(`v2`), 10)
					}, a = n.getAttribute(`r1`), o = n.getAttribute(`r2`);
					a !== null && (i.r1 = parseFloat(a)), o !== null && (i.r2 = parseFloat(o)), t.beams.push(i);
				}
				let i = e.getElementsByTagNameNS(E$3, `ball`);
				for (let e = 0; e < i.length; e++) {
					let n = i[e], r = { vindex: parseInt(n.getAttribute(`vindex`), 10) }, a = n.getAttribute(`r`);
					a !== null && (r.r = parseFloat(a)), t.balls.push(r);
				}
				return t;
			}
			function R(e) {
				let t = [], n = e.querySelectorAll(`component`);
				for (let e = 0; e < n.length; e++) {
					let r = n[e], i = z(r);
					t.push(i);
				}
				return t;
			}
			function z(e) {
				let t = {};
				t.objectId = e.getAttribute(`objectid`);
				let n = e.getAttribute(`transform`);
				return n && (t.transform = B(n)), t;
			}
			function B(e) {
				let t = [];
				e.split(` `).forEach(function(e) {
					t.push(parseFloat(e));
				});
				let n = new V$5();
				return n.set(t[0], t[3], t[6], t[9], t[1], t[4], t[7], t[10], t[2], t[5], t[8], t[11], 0, 0, 0, 1), n;
			}
			function V(e) {
				let t = { type: e.getAttribute(`type`) }, n = e.getAttribute(`id`);
				n && (t.id = n);
				let r = e.getAttribute(`pid`);
				r && (t.pid = r);
				let i = e.getAttribute(`pindex`);
				i && (t.pindex = i);
				let a = e.getAttribute(`thumbnail`);
				a && (t.thumbnail = a);
				let o = e.getAttribute(`partnumber`);
				o && (t.partnumber = o);
				let s = e.getAttribute(`name`);
				s && (t.name = s);
				let c = e.querySelector(`mesh`);
				c && (t.mesh = I(c));
				let l = e.querySelector(`components`);
				return l && (t.components = R(l)), t;
			}
			function H(e) {
				let t = {};
				t.basematerials = /* @__PURE__ */ new Map();
				let n = e.querySelectorAll(`basematerials`);
				for (let e = 0; e < n.length; e++) {
					let r = n[e], i = te(r);
					t.basematerials.set(i.id, i);
				}
				t.texture2d = /* @__PURE__ */ new Map();
				let r = e.querySelectorAll(`texture2d`);
				for (let e = 0; e < r.length; e++) {
					let n = r[e], i = ne(n);
					t.texture2d.set(i.id, i);
				}
				t.colorgroup = /* @__PURE__ */ new Map();
				let i = e.querySelectorAll(`colorgroup`);
				for (let e = 0; e < i.length; e++) {
					let n = i[e], r = j(n);
					t.colorgroup.set(r.id, r);
				}
				let a = e.querySelectorAll(`implicitfunction`);
				a.length > 0 && (t.implicitfunction = /* @__PURE__ */ new Map());
				for (let e = 0; e < a.length; e++) {
					let n = a[e], r = N(n);
					t.implicitfunction.set(r.id, r);
				}
				t.pbmetallicdisplayproperties = /* @__PURE__ */ new Map();
				let o = e.querySelectorAll(`pbmetallicdisplayproperties`);
				for (let e = 0; e < o.length; e++) {
					let n = o[e], r = P(n);
					t.pbmetallicdisplayproperties.set(r.id, r);
				}
				t.texture2dgroup = /* @__PURE__ */ new Map();
				let s = e.querySelectorAll(`texture2dgroup`);
				for (let e = 0; e < s.length; e++) {
					let n = s[e], r = re(n);
					t.texture2dgroup.set(r.id, r);
				}
				t.object = /* @__PURE__ */ new Map();
				let c = e.querySelectorAll(`object`);
				for (let e = 0; e < c.length; e++) {
					let n = c[e], r = V(n);
					t.object.set(r.id, r);
				}
				return t;
			}
			function U(e) {
				let t = [], n = e.querySelectorAll(`item`);
				for (let e = 0; e < n.length; e++) {
					let r = n[e], i = { objectId: r.getAttribute(`objectid`) }, a = r.getAttribute(`transform`);
					a && (i.transform = B(a)), t.push(i);
				}
				return t;
			}
			function W(e) {
				let t = { unit: e.getAttribute(`unit`) || `millimeter` }, n = e.querySelectorAll(`metadata`);
				n && (t.metadata = A(n));
				let r = e.querySelector(`resources`);
				r && (t.resources = H(r));
				let i = e.querySelector(`build`);
				return i && (t.build = U(i)), t;
			}
			function G(e, t, r, i) {
				let a = e.texid, o = r.resources.texture2d.get(a);
				if (o) {
					let e = i[o.path], t = o.contenttype, r = new Blob([e], { type: t }), a = URL.createObjectURL(r), s = D.load(a, function() {
						URL.revokeObjectURL(a);
					});
					switch (s.colorSpace = w$2, o.tilestyleu) {
						case `wrap`:
							s.wrapS = Pe;
							break;
						case `mirror`:
							s.wrapS = Ie$1;
							break;
						case `none`:
						case `clamp`:
							s.wrapS = Fe$1;
							break;
						default: s.wrapS = Pe;
					}
					switch (o.tilestylev) {
						case `wrap`:
							s.wrapT = Pe;
							break;
						case `mirror`:
							s.wrapT = Ie$1;
							break;
						case `none`:
						case `clamp`:
							s.wrapT = Fe$1;
							break;
						default: s.wrapT = Pe;
					}
					switch (o.filter) {
						case `auto`:
							s.magFilter = He$1, s.minFilter = Ge$1;
							break;
						case `linear`:
							s.magFilter = He$1, s.minFilter = He$1, s.generateMipmaps = !1;
							break;
						case `nearest`:
							s.magFilter = Le$1, s.minFilter = Le$1, s.generateMipmaps = !1;
							break;
						default: s.magFilter = He$1, s.minFilter = Ge$1;
					}
					return s;
				}
				return null;
			}
			function ie(e, n, r, i, a, s, c) {
				let l = c.pindex, u = /* @__PURE__ */ new Map();
				for (let e = 0, t = n.length; e < t; e++) {
					let t = n[e], r = String(t.p1 === void 0 ? l : t.p1);
					u.has(r) === !1 && u.set(r, []), u.get(r).push(t);
				}
				let d = [];
				for (let [n, l] of u) {
					let u = e.basematerials[n], p = X(u, i, a, s, c, ue), m = new J$3(), h = [], g = r.vertices;
					for (let e = 0, t = l.length; e < t; e++) {
						let t = l[e];
						h.push(g[t.v1 * 3 + 0]), h.push(g[t.v1 * 3 + 1]), h.push(g[t.v1 * 3 + 2]), h.push(g[t.v2 * 3 + 0]), h.push(g[t.v2 * 3 + 1]), h.push(g[t.v2 * 3 + 2]), h.push(g[t.v3 * 3 + 0]), h.push(g[t.v3 * 3 + 1]), h.push(g[t.v3 * 3 + 2]);
					}
					m.setAttribute(`position`, new K$2(h, 3));
					let _ = new ms(m, p);
					d.push(_);
				}
				return d;
			}
			function K(e, n, r, i, a, s, c) {
				let l = new J$3(), u = [], d = [], m = r.vertices, h = e.uvs;
				for (let e = 0, t = n.length; e < t; e++) {
					let t = n[e];
					u.push(m[t.v1 * 3 + 0]), u.push(m[t.v1 * 3 + 1]), u.push(m[t.v1 * 3 + 2]), u.push(m[t.v2 * 3 + 0]), u.push(m[t.v2 * 3 + 1]), u.push(m[t.v2 * 3 + 2]), u.push(m[t.v3 * 3 + 0]), u.push(m[t.v3 * 3 + 1]), u.push(m[t.v3 * 3 + 2]), d.push(h[t.p1 * 2 + 0]), d.push(h[t.p1 * 2 + 1]), d.push(h[t.p2 * 2 + 0]), d.push(h[t.p2 * 2 + 1]), d.push(h[t.p3 * 2 + 0]), d.push(h[t.p3 * 2 + 1]);
				}
				l.setAttribute(`position`, new K$2(u, 3)), l.setAttribute(`uv`, new K$2(d, 2));
				return new ms(l, new Ju({
					map: X(e, i, a, s, c, G),
					flatShading: !0
				}));
			}
			function q(e, n, r, i) {
				let a = new J$3(), s = [], c = [], l = r.vertices, u = e.colors;
				for (let e = 0, t = n.length; e < t; e++) {
					let t = n[e], r = t.v1, a = t.v2, o = t.v3;
					s.push(l[r * 3 + 0]), s.push(l[r * 3 + 1]), s.push(l[r * 3 + 2]), s.push(l[a * 3 + 0]), s.push(l[a * 3 + 1]), s.push(l[a * 3 + 2]), s.push(l[o * 3 + 0]), s.push(l[o * 3 + 1]), s.push(l[o * 3 + 2]);
					let d = t.p1 === void 0 ? i.pindex : t.p1, f = t.p2 === void 0 ? d : t.p2, p = t.p3 === void 0 ? d : t.p3;
					c.push(u[d * 3 + 0]), c.push(u[d * 3 + 1]), c.push(u[d * 3 + 2]), c.push(u[f * 3 + 0]), c.push(u[f * 3 + 1]), c.push(u[f * 3 + 2]), c.push(u[p * 3 + 0]), c.push(u[p * 3 + 1]), c.push(u[p * 3 + 2]);
				}
				a.setAttribute(`position`, new K$2(s, 3)), a.setAttribute(`color`, new K$2(c, 3));
				return new ms(a, new Ju({
					vertexColors: !0,
					flatShading: !0
				}));
			}
			function J(n) {
				let r = new J$3();
				r.setIndex(new G$3(n.triangles, 1)), r.setAttribute(`position`, new G$3(n.vertices, 3));
				return new ms(r, new Ju({
					name: Fd.DEFAULT_MATERIAL_NAME,
					color: 16777215,
					flatShading: !0
				}));
			}
			function Y(e) {
				let t = e.beamlattice, n = e.vertices, r = [], a = new R$3(), o = new R$3(), s = new R$3(), c = new R$3(0, 1, 0), l = new ci(), m = new V$5(), h = t.beams, g = t.cap !== `butt`, v = /* @__PURE__ */ new Map();
				for (let e = 0; e < h.length; e++) {
					let u = h[e];
					a.fromArray(n, u.v1 * 3), o.fromArray(n, u.v2 * 3);
					let d = a.distanceTo(o);
					if (d < t.minLength) continue;
					let f = u.r1 === void 0 ? t.radius : u.r1, p = u.r2 === void 0 ? f : u.r2, _ = new Yc(p, f, d, 8, 1, g);
					s.subVectors(o, a).divideScalar(d), l.setFromUnitVectors(c, s), m.makeRotationFromQuaternion(l), m.setPosition(a.add(o).multiplyScalar(.5)), _.applyMatrix4(m), r.push(_), g && (v.set(u.v1, Math.max(f, v.get(u.v1) || 0)), v.set(u.v2, Math.max(p, v.get(u.v2) || 0))), t.ballMode === `all` && (v.set(u.v1, Math.max(t.ballRadius, v.get(u.v1) || 0)), v.set(u.v2, Math.max(t.ballRadius, v.get(u.v2) || 0)));
				}
				let y = t.balls;
				for (let e = 0; e < y.length; e++) {
					let n = y[e], r = n.r === void 0 ? t.ballRadius : n.r;
					v.set(n.vindex, Math.max(r, v.get(n.vindex) || 0));
				}
				for (let [e, t] of v) {
					let i = new Du(t, 8, 6);
					a.fromArray(n, e * 3), i.translate(a.x, a.y, a.z), r.push(i);
				}
				return new ms(g$4(r), new Ju({
					name: Fd.DEFAULT_MATERIAL_NAME,
					color: 16777215
				}));
			}
			function ae(e, t, n, r, i, a) {
				let o = [];
				for (let [s, c] of e) switch (oe(s, r)) {
					case `material`:
						let e = ie(r.resources.basematerials.get(s), c, t, n, r, i, a);
						for (let t = 0, n = e.length; t < n; t++) o.push(e[t]);
						break;
					case `texture`:
						let l = r.resources.texture2dgroup.get(s);
						o.push(K(l, c, t, n, r, i, a));
						break;
					case `vertexColors`:
						let u = r.resources.colorgroup.get(s);
						o.push(q(u, c, t, a));
						break;
					case `default`:
						o.push(J(t));
						break;
					default: console.error(`THREE.3MFLoader: Unsupported resource type.`);
				}
				if (a.name) for (let e = 0; e < o.length; e++) o[e].name = a.name;
				return o;
			}
			function oe(e, t) {
				if (t.resources.texture2dgroup.has(e)) return `texture`;
				if (t.resources.basematerials.has(e)) return `material`;
				if (t.resources.colorgroup.has(e)) return `vertexColors`;
				if (e === "default") return `default`;
			}
			function se(e, t) {
				let n = /* @__PURE__ */ new Map(), r = e.triangleProperties, i = t.pid;
				for (let e = 0, t = r.length; e < t; e++) {
					let t = r[e], a = t.pid === void 0 ? i : t.pid;
					a === void 0 && (a = `default`), n.has(a) === !1 && n.set(a, []), n.get(a).push(t);
				}
				return n;
			}
			function ce(e, t, n, r, i) {
				let a = new sa(), o = ae(se(e, i), e, t, n, r, i);
				if (e.beamlattice !== void 0) {
					let t = Y(e);
					i.name && (t.name = i.name), o.push(t);
				}
				for (let e = 0, t = o.length; e < t; e++) a.add(o[e]);
				return a;
			}
			function le(e, t, n) {
				if (!e) return;
				let r = [], i = Object.keys(e);
				for (let e = 0; e < i.length; e++) {
					let t = i[e];
					for (let e = 0; e < b.availableExtensions.length; e++) {
						let n = b.availableExtensions[e];
						n.ns === t && r.push(n);
					}
				}
				for (let i = 0; i < r.length; i++) {
					let a = r[i];
					a.apply(n, e[a.ns], t);
				}
			}
			function X(e, t, n, r, i, a) {
				return e.build === void 0 && (e.build = a(e, t, n, r, i)), e.build;
			}
			function ue(e, t, n) {
				let r, i = e.displaypropertiesid, a = n.resources.pbmetallicdisplayproperties;
				if (i !== null && a.has(i)) {
					let t = a.get(i).data[e.index];
					r = new Ku({
						flatShading: !0,
						roughness: t.roughness,
						metalness: t.metallicness
					});
				} else r = new Ju({ flatShading: !0 });
				r.name = e.name;
				let o = e.displaycolor, s = o.substring(0, 7);
				return r.color.setStyle(s, w$2), o.length === 9 && (r.opacity = parseInt(o.charAt(7) + o.charAt(8), 16) / 255), r;
			}
			function Z(e, t, n, r) {
				let i = new sa();
				for (let a = 0; a < e.length; a++) {
					let o = e[a], s = t.get(o.objectId);
					s === void 0 && (Q(o.objectId, t, n, r), s = t.get(o.objectId));
					let c = s.clone(), l = o.transform;
					l && c.applyMatrix4(l), i.add(c);
				}
				return i;
			}
			function Q(e, t, n, r) {
				let i = n.resources.object.get(e);
				if (i.mesh) {
					let e = i.mesh, a = n.extensions, o = n.xml;
					le(a, e, o), t.set(i.id, X(e, t, n, r, i, ce));
				} else {
					let e = i.components;
					t.set(i.id, X(e, t, n, r, i, Z));
				}
				i.name && (t.get(i.id).name = i.name), n.resources.implicitfunction && console.warn(`THREE.ThreeMFLoader: Implicit Functions are implemented in data-only.`, n.resources.implicitfunction);
			}
			function de(e) {
				let t = e.model, n = e.modelRels, r = /* @__PURE__ */ new Map(), i = Object.keys(t), a = {};
				if (n) for (let t = 0, r = n.length; t < r; t++) {
					let r = n[t], i = r.target.substring(1);
					e.texture[i] && (a[r.target] = e.texture[i]);
				}
				for (let e = 0; e < i.length; e++) {
					let n = t[i[e]], o = Array.from(n.resources.object.keys());
					for (let e = 0; e < o.length; e++) {
						let t = o[e];
						Q(t, r, n, a);
					}
				}
				return r;
			}
			function fe(e) {
				for (let t = 0; t < e.length; t++) {
					let n = e[t];
					if (n.target.split(`.`).pop().toLowerCase() === `model`) return n;
				}
			}
			function pe(e, t) {
				let n = new sa(), r = fe(t.rels), i = t.model[r.target.substring(1)].build;
				for (let t = 0; t < i.length; t++) {
					let r = i[t], a = e.get(r.objectId).clone(), o = r.transform;
					o && a.applyMatrix4(o), n.add(a);
				}
				return n;
			}
			let $ = O(a);
			return pe(de($), $);
		}
		addExtension(e) {
			this.availableExtensions.push(e);
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/collada/ColladaParser.js
	function o$2(e, t) {
		let n = [], r = e.childNodes;
		for (let e = 0, i = r.length; e < i; e++) {
			let i = r[e];
			i.nodeName === t && n.push(i);
		}
		return n;
	}
	function s$3(e) {
		return e.length === 0 ? [] : e.trim().split(/\s+/);
	}
	function c$4(e) {
		return e.length === 0 ? [] : e.trim().split(/\s+/).map(parseFloat);
	}
	function l$2(e) {
		return e.length === 0 ? [] : e.trim().split(/\s+/).map((e) => parseInt(e));
	}
	function u$1(e) {
		return e.substring(1);
	}
	var d = class {
		constructor() {
			this.count = 0;
		}
		generateId() {
			return `three_default_` + this.count++;
		}
		parse(e) {
			if (e.length === 0) return null;
			let t = new DOMParser().parseFromString(e, `application/xml`), n = o$2(t, `COLLADA`)[0], r = t.getElementsByTagName(`parsererror`)[0];
			if (r !== void 0) {
				let e = o$2(r, `div`)[0], t;
				return t = e ? e.textContent : this.parserErrorToText(r), console.error(`THREE.ColladaLoader: Failed to parse collada file.
`, t), null;
			}
			let i = n.getAttribute(`version`);
			console.debug(`THREE.ColladaLoader: File version`, i);
			let a = this.parseAsset(o$2(n, `asset`)[0]), s = {
				animations: Object.create(null),
				clips: Object.create(null),
				controllers: Object.create(null),
				images: Object.create(null),
				effects: Object.create(null),
				materials: Object.create(null),
				cameras: Object.create(null),
				lights: Object.create(null),
				geometries: Object.create(null),
				nodes: Object.create(null),
				visualScenes: Object.create(null),
				kinematicsModels: Object.create(null),
				physicsModels: Object.create(null),
				kinematicsScenes: Object.create(null),
				joints: Object.create(null)
			};
			return this.library = s, this.collada = n, this.prepareNodes(n), this.parseLibrary(n, `library_animations`, `animation`, this.parseAnimation.bind(this)), this.parseLibrary(n, `library_animation_clips`, `animation_clip`, this.parseAnimationClip.bind(this)), this.parseLibrary(n, `library_controllers`, `controller`, this.parseController.bind(this)), this.parseLibrary(n, `library_images`, `image`, this.parseImage.bind(this)), this.parseLibrary(n, `library_effects`, `effect`, this.parseEffect.bind(this)), this.parseLibrary(n, `library_materials`, `material`, this.parseMaterial.bind(this)), this.parseLibrary(n, `library_cameras`, `camera`, this.parseCamera.bind(this)), this.parseLibrary(n, `library_lights`, `light`, this.parseLight.bind(this)), this.parseLibrary(n, `library_geometries`, `geometry`, this.parseGeometry.bind(this)), this.parseLibrary(n, `library_nodes`, `node`, this.parseNode.bind(this)), this.parseLibrary(n, `library_visual_scenes`, `visual_scene`, this.parseVisualScene.bind(this)), this.parseLibrary(n, `library_joints`, `joint`, this.parseLibraryJoint.bind(this)), this.parseLibrary(n, `library_kinematics_models`, `kinematics_model`, this.parseKinematicsModel.bind(this)), this.parseLibrary(n, `library_physics_models`, `physics_model`, this.parsePhysicsModel.bind(this)), this.parseLibrary(n, `scene`, `instance_kinematics_scene`, this.parseKinematicsScene.bind(this)), {
				library: s,
				asset: a,
				collada: n
			};
		}
		parserErrorToText(e) {
			let t = [], n = [e];
			for (; n.length;) {
				let e = n.shift();
				e.nodeType === Node.TEXT_NODE ? t.push(e.textContent) : (t.push(`
`), n.push(...e.childNodes));
			}
			return t.join(``).trim();
		}
		parseAsset(e) {
			return {
				unit: this.parseAssetUnit(o$2(e, `unit`)[0]),
				upAxis: this.parseAssetUpAxis(o$2(e, `up_axis`)[0])
			};
		}
		parseAssetUnit(e) {
			return e !== void 0 && e.hasAttribute(`meter`) === !0 ? parseFloat(e.getAttribute(`meter`)) : 1;
		}
		parseAssetUpAxis(e) {
			return e === void 0 ? `Y_UP` : e.textContent;
		}
		parseLibrary(e, t, n, r) {
			let i = o$2(e, t)[0];
			if (i !== void 0) {
				let e = o$2(i, n);
				for (let t = 0; t < e.length; t++) r(e[t]);
			}
		}
		parseAnimation(e) {
			let t = {
				sources: {},
				samplers: {},
				channels: {}
			}, r = !1;
			for (let n = 0, i = e.childNodes.length; n < i; n++) {
				let i = e.childNodes[n];
				if (i.nodeType !== 1) continue;
				let a;
				switch (i.nodeName) {
					case `source`:
						a = i.getAttribute(`id`), t.sources[a] = this.parseSource(i);
						break;
					case `sampler`:
						a = i.getAttribute(`id`), t.samplers[a] = this.parseAnimationSampler(i);
						break;
					case `channel`:
						a = i.getAttribute(`target`), t.channels[a] = this.parseAnimationChannel(i);
						break;
					case `animation`: this.parseAnimation(i), r = !0;
				}
			}
			r === !1 && (this.library.animations[e.getAttribute(`id`) || si.generateUUID()] = t);
		}
		parseAnimationSampler(e) {
			let t = { inputs: {} };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1 && r.nodeName === `input`) {
					let e = u$1(r.getAttribute(`source`)), n = r.getAttribute(`semantic`);
					t.inputs[n] = e;
				}
			}
			return t;
		}
		parseAnimationChannel(e) {
			let t = {}, n = e.getAttribute(`target`).split(`/`), r = n.shift(), i = n.shift(), a = i.indexOf(`(`) !== -1, o = i.indexOf(`.`) !== -1;
			if (o) n = i.split(`.`), i = n.shift(), t.member = n.shift();
			else if (a) {
				let e = i.split(`(`);
				i = e.shift();
				for (let t = 0; t < e.length; t++) e[t] = parseInt(e[t].replace(/\)/, ``));
				t.indices = e;
			}
			return t.id = r, t.sid = i, t.arraySyntax = a, t.memberSyntax = o, t.sampler = u$1(e.getAttribute(`source`)), t;
		}
		parseAnimationClip(e) {
			let t = {
				name: e.getAttribute(`id`) || `default`,
				start: parseFloat(e.getAttribute(`start`) || 0),
				end: parseFloat(e.getAttribute(`end`) || 0),
				animations: []
			};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `instance_animation` && t.animations.push(u$1(r.getAttribute(`url`)));
			}
			this.library.clips[e.getAttribute(`id`)] = t;
		}
		parseController(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `skin`:
						t.id = u$1(r.getAttribute(`source`)), t.skin = this.parseSkin(r);
						break;
					case `morph`: t.id = u$1(r.getAttribute(`source`)), console.warn(`THREE.ColladaLoader: Morph target animation not supported yet.`);
				}
			}
			this.library.controllers[e.getAttribute(`id`)] = t;
		}
		parseSkin(e) {
			let t = { sources: {} };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `bind_shape_matrix`:
						t.bindShapeMatrix = c$4(r.textContent);
						break;
					case `source`:
						let e = r.getAttribute(`id`);
						t.sources[e] = this.parseSource(r);
						break;
					case `joints`:
						t.joints = this.parseJoints(r);
						break;
					case `vertex_weights`: t.vertexWeights = this.parseVertexWeights(r);
				}
			}
			return t;
		}
		parseJoints(e) {
			let t = { inputs: {} };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1 && r.nodeName === `input`) {
					let e = r.getAttribute(`semantic`), n = u$1(r.getAttribute(`source`));
					t.inputs[e] = n;
				}
			}
			return t;
		}
		parseVertexWeights(e) {
			let t = { inputs: {} };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `input`:
						let e = r.getAttribute(`semantic`), n = u$1(r.getAttribute(`source`)), i = parseInt(r.getAttribute(`offset`));
						t.inputs[e] = {
							id: n,
							offset: i
						};
						break;
					case `vcount`:
						t.vcount = l$2(r.textContent);
						break;
					case `v`: t.v = l$2(r.textContent);
				}
			}
			return t;
		}
		parseImage(e) {
			let t = { init_from: o$2(e, `init_from`)[0].textContent };
			this.library.images[e.getAttribute(`id`)] = t;
		}
		parseEffect(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `profile_COMMON` && (t.profile = this.parseEffectProfileCOMMON(r));
			}
			this.library.effects[e.getAttribute(`id`)] = t;
		}
		parseEffectProfileCOMMON(e) {
			let t = {
				surfaces: {},
				samplers: {}
			};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `newparam`:
						this.parseEffectNewparam(r, t);
						break;
					case `technique`:
						t.technique = this.parseEffectTechnique(r);
						break;
					case `extra`: t.extra = this.parseEffectExtra(r);
				}
			}
			return t;
		}
		parseEffectNewparam(e, t) {
			let n = e.getAttribute(`sid`);
			for (let r = 0, i = e.childNodes.length; r < i; r++) {
				let i = e.childNodes[r];
				if (i.nodeType === 1) switch (i.nodeName) {
					case `surface`:
						t.surfaces[n] = this.parseEffectSurface(i);
						break;
					case `sampler2D`: t.samplers[n] = this.parseEffectSampler(i);
				}
			}
		}
		parseEffectSurface(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `init_from` && (t.init_from = r.textContent);
			}
			return t;
		}
		parseEffectSampler(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `source` && (t.source = r.textContent);
			}
			return t;
		}
		parseEffectTechnique(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `constant`:
					case `lambert`:
					case `blinn`:
					case `phong`:
						t.type = r.nodeName, t.parameters = this.parseEffectParameters(r);
						break;
					case `extra`: t.extra = this.parseEffectExtra(r);
				}
			}
			return t;
		}
		parseEffectParameters(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `emission`:
					case `diffuse`:
					case `specular`:
					case `bump`:
					case `ambient`:
					case `shininess`:
					case `transparency`:
						t[r.nodeName] = this.parseEffectParameter(r);
						break;
					case `transparent`: t[r.nodeName] = {
						opaque: r.hasAttribute(`opaque`) ? r.getAttribute(`opaque`) : `A_ONE`,
						data: this.parseEffectParameter(r)
					};
				}
			}
			return t;
		}
		parseEffectParameter(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `color`:
						t[r.nodeName] = c$4(r.textContent);
						break;
					case `float`:
						t[r.nodeName] = parseFloat(r.textContent);
						break;
					case `texture`: t[r.nodeName] = {
						id: r.getAttribute(`texture`),
						extra: this.parseEffectParameterTexture(r)
					};
				}
			}
			return t;
		}
		parseEffectParameterTexture(e) {
			let t = { technique: {} };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `extra` && this.parseEffectParameterTextureExtra(r, t);
			}
			return t;
		}
		parseEffectParameterTextureExtra(e, t) {
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `technique` && this.parseEffectParameterTextureExtraTechnique(r, t);
			}
		}
		parseEffectParameterTextureExtraTechnique(e, t) {
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `repeatU`:
					case `repeatV`:
					case `offsetU`:
					case `offsetV`:
						t.technique[r.nodeName] = parseFloat(r.textContent);
						break;
					case `wrapU`:
					case `wrapV`:
						r.textContent.toUpperCase() === `TRUE` ? t.technique[r.nodeName] = 1 : r.textContent.toUpperCase() === `FALSE` ? t.technique[r.nodeName] = 0 : t.technique[r.nodeName] = parseInt(r.textContent);
						break;
					case `bump`: t[r.nodeName] = this.parseEffectExtraTechniqueBump(r);
				}
			}
		}
		parseEffectExtra(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `technique` && (t.technique = this.parseEffectExtraTechnique(r));
			}
			return t;
		}
		parseEffectExtraTechnique(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `double_sided`:
						t[r.nodeName] = parseInt(r.textContent);
						break;
					case `bump`: t[r.nodeName] = this.parseEffectExtraTechniqueBump(r);
				}
			}
			return t;
		}
		parseEffectExtraTechniqueBump(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `texture` && (t[r.nodeName] = {
					id: r.getAttribute(`texture`),
					texcoord: r.getAttribute(`texcoord`),
					extra: this.parseEffectParameterTexture(r)
				});
			}
			return t;
		}
		parseMaterial(e) {
			let t = { name: e.getAttribute(`name`) };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `instance_effect` && (t.url = u$1(r.getAttribute(`url`)));
			}
			this.library.materials[e.getAttribute(`id`)] = t;
		}
		parseCamera(e) {
			let t = { name: e.getAttribute(`name`) };
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `optics` && (t.optics = this.parseCameraOptics(r));
			}
			this.library.cameras[e.getAttribute(`id`)] = t;
		}
		parseCameraOptics(e) {
			for (let t = 0; t < e.childNodes.length; t++) {
				let n = e.childNodes[t];
				if (n.nodeName === `technique_common`) return this.parseCameraTechnique(n);
			}
			return {};
		}
		parseCameraTechnique(e) {
			let t = {};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				switch (r.nodeName) {
					case `perspective`:
					case `orthographic`: t.technique = r.nodeName, t.parameters = this.parseCameraParameters(r);
				}
			}
			return t;
		}
		parseCameraParameters(e) {
			let t = {};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				switch (r.nodeName) {
					case `xfov`:
					case `yfov`:
					case `xmag`:
					case `ymag`:
					case `znear`:
					case `zfar`:
					case `aspect_ratio`: t[r.nodeName] = parseFloat(r.textContent);
				}
			}
			return t;
		}
		parseLight(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `technique_common` && (t = this.parseLightTechnique(r));
			}
			this.library.lights[e.getAttribute(`id`)] = t;
		}
		parseLightTechnique(e) {
			let t = {};
			for (let n = 0, r = e.childNodes.length; n < r; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `directional`:
					case `point`:
					case `spot`:
					case `ambient`: t.technique = r.nodeName, t.parameters = this.parseLightParameters(r);
				}
			}
			return t;
		}
		parseLightParameters(n) {
			let r = {};
			for (let i = 0, o = n.childNodes.length; i < o; i++) {
				let o = n.childNodes[i];
				if (o.nodeType === 1) switch (o.nodeName) {
					case `color`:
						let n = c$4(o.textContent);
						r.color = new U$3().fromArray(n), gi.colorSpaceToWorking(r.color, Sn);
						break;
					case `falloff_angle`:
						r.falloffAngle = parseFloat(o.textContent);
						break;
					case `quadratic_attenuation`:
						let i = parseFloat(o.textContent);
						r.distance = i ? Math.sqrt(1 / i) : 0;
				}
			}
			return r;
		}
		parseGeometry(e) {
			let t = {
				name: e.getAttribute(`name`),
				sources: {},
				vertices: {},
				primitives: []
			}, n = o$2(e, `mesh`)[0];
			if (n !== void 0) {
				for (let e = 0; e < n.childNodes.length; e++) {
					let r = n.childNodes[e];
					if (r.nodeType !== 1) continue;
					let i = r.getAttribute(`id`);
					switch (r.nodeName) {
						case `source`:
							t.sources[i] = this.parseSource(r);
							break;
						case `vertices`:
							t.vertices = this.parseGeometryVertices(r);
							break;
						case `polygons`:
						case `lines`:
						case `linestrips`:
						case `polylist`:
						case `triangles`: t.primitives.push(this.parseGeometryPrimitive(r));
					}
				}
				this.library.geometries[e.getAttribute(`id`)] = t;
			}
		}
		parseSource(e) {
			let t = {
				array: [],
				stride: 3
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `float_array`:
						t.array = c$4(r.textContent);
						break;
					case `Name_array`:
						t.array = s$3(r.textContent);
						break;
					case `technique_common`:
						let e = o$2(r, `accessor`)[0];
						e !== void 0 && (t.stride = parseInt(e.getAttribute(`stride`)));
				}
			}
			return t;
		}
		parseGeometryVertices(e) {
			let t = {};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && (t[r.getAttribute(`semantic`)] = u$1(r.getAttribute(`source`)));
			}
			return t;
		}
		parseGeometryPrimitive(e) {
			let t = {
				type: e.nodeName,
				material: e.getAttribute(`material`),
				count: parseInt(e.getAttribute(`count`)),
				inputs: {},
				stride: 0,
				hasUV: !1
			}, n = [];
			for (let r = 0, i = e.childNodes.length; r < i; r++) {
				let i = e.childNodes[r];
				if (i.nodeType === 1) switch (i.nodeName) {
					case `input`:
						let e = u$1(i.getAttribute(`source`)), r = i.getAttribute(`semantic`), a = parseInt(i.getAttribute(`offset`)), o = parseInt(i.getAttribute(`set`)), s = o > 0 ? r + o : r;
						t.inputs[s] = {
							id: e,
							offset: a
						}, t.stride = Math.max(t.stride, a + 1), r === `TEXCOORD` && (t.hasUV = !0);
						break;
					case `vcount`:
						t.vcount = l$2(i.textContent);
						break;
					case `p`: t.p = l$2(i.textContent), n.push(t.p);
				}
			}
			return t.type === `polygons` && (t.p = n.flat(), t.vcount = n.map((e) => e.length / t.stride)), t;
		}
		parseLibraryJoint(e) {
			this.library.joints[e.getAttribute(`id`)] = this.parseKinematicsJoint(e);
		}
		parseKinematicsModel(e) {
			let t = {
				name: e.getAttribute(`name`) || ``,
				joints: {},
				links: []
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `technique_common` && this.parseKinematicsTechniqueCommon(r, t);
			}
			this.library.kinematicsModels[e.getAttribute(`id`)] = t;
		}
		parseKinematicsTechniqueCommon(e, t) {
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `joint`:
						t.joints[r.getAttribute(`sid`)] = this.parseKinematicsJoint(r);
						break;
					case `instance_joint`:
						t.joints[r.getAttribute(`sid`)] = this.library.joints[u$1(r.getAttribute(`url`))];
						break;
					case `link`: t.links.push(this.parseKinematicsLink(r));
				}
			}
		}
		parseKinematicsJoint(e) {
			let t;
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `prismatic`:
					case `revolute`: t = this.parseKinematicsJointParameter(r);
				}
			}
			return t;
		}
		parseKinematicsJointParameter(e) {
			let t = {
				sid: e.getAttribute(`sid`),
				name: e.getAttribute(`name`) || ``,
				axis: new R$3(),
				limits: {
					min: 0,
					max: 0
				},
				type: e.nodeName,
				static: !1,
				zeroPosition: 0,
				middlePosition: 0
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `axis`:
						let e = c$4(r.textContent);
						t.axis.fromArray(e);
						break;
					case `limits`:
						let n = r.getElementsByTagName(`max`)[0], i = r.getElementsByTagName(`min`)[0];
						t.limits.max = parseFloat(n.textContent), t.limits.min = parseFloat(i.textContent);
				}
			}
			return t.limits.min >= t.limits.max && (t.static = !0), t.middlePosition = (t.limits.min + t.limits.max) / 2, t;
		}
		parseKinematicsLink(e) {
			let t = {
				sid: e.getAttribute(`sid`),
				name: e.getAttribute(`name`) || ``,
				attachments: [],
				transforms: []
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `attachment_full`:
						t.attachments.push(this.parseKinematicsAttachment(r));
						break;
					case `matrix`:
					case `translate`:
					case `rotate`: t.transforms.push(this.parseKinematicsTransform(r));
				}
			}
			return t;
		}
		parseKinematicsAttachment(e) {
			let t = {
				joint: e.getAttribute(`joint`).split(`/`).pop(),
				transforms: [],
				links: []
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `link`:
						t.links.push(this.parseKinematicsLink(r));
						break;
					case `matrix`:
					case `translate`:
					case `rotate`: t.transforms.push(this.parseKinematicsTransform(r));
				}
			}
			return t;
		}
		parseKinematicsTransform(e) {
			let t = { type: e.nodeName }, a = c$4(e.textContent);
			switch (t.type) {
				case `matrix`:
					t.obj = new V$5(), t.obj.fromArray(a).transpose();
					break;
				case `translate`:
					t.obj = new R$3(), t.obj.fromArray(a);
					break;
				case `rotate`: t.obj = new R$3(), t.obj.fromArray(a), t.angle = si.degToRad(a[3]);
			}
			return t;
		}
		parsePhysicsModel(e) {
			let t = {
				name: e.getAttribute(`name`) || ``,
				rigidBodies: {}
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `rigid_body` && (t.rigidBodies[r.getAttribute(`name`)] = {}, this.parsePhysicsRigidBody(r, t.rigidBodies[r.getAttribute(`name`)]));
			}
			this.library.physicsModels[e.getAttribute(`id`)] = t;
		}
		parsePhysicsRigidBody(e, t) {
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `technique_common` && this.parsePhysicsTechniqueCommon(r, t);
			}
		}
		parsePhysicsTechniqueCommon(e, t) {
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1) switch (r.nodeName) {
					case `inertia`:
						t.inertia = c$4(r.textContent);
						break;
					case `mass`: t.mass = c$4(r.textContent)[0];
				}
			}
		}
		parseKinematicsScene(e) {
			let t = { bindJointAxis: [] };
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				r.nodeType === 1 && r.nodeName === `bind_joint_axis` && t.bindJointAxis.push(this.parseKinematicsBindJointAxis(r));
			}
			this.library.kinematicsScenes[u$1(e.getAttribute(`url`))] = t;
		}
		parseKinematicsBindJointAxis(e) {
			let t = { target: e.getAttribute(`target`).split(`/`).pop() };
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				if (r.nodeType === 1 && r.nodeName === `axis`) {
					t.axis = r.getElementsByTagName(`param`)[0].textContent;
					let e = t.axis.split(`inst_`).pop().split(`axis`)[0];
					t.jointIndex = e.substring(0, e.length - 1);
				}
			}
			return t;
		}
		prepareNodes(e) {
			let t = e.getElementsByTagName(`node`);
			for (let e = 0; e < t.length; e++) {
				let n = t[e];
				n.hasAttribute(`id`) === !1 && n.setAttribute(`id`, this.generateId());
			}
		}
		parseNode(e) {
			let t = new V$5(), a = new R$3(), o = {
				name: e.getAttribute(`name`) || ``,
				type: e.getAttribute(`type`),
				id: e.getAttribute(`id`),
				sid: e.getAttribute(`sid`),
				matrix: new V$5(),
				nodes: [],
				instanceCameras: [],
				instanceControllers: [],
				instanceLights: [],
				instanceGeometries: [],
				instanceNodes: [],
				transforms: {},
				transformData: {},
				transformOrder: []
			};
			for (let r = 0; r < e.childNodes.length; r++) {
				let i = e.childNodes[r];
				if (i.nodeType !== 1) continue;
				let s;
				switch (i.nodeName) {
					case `node`:
						o.nodes.push(i.getAttribute(`id`)), this.parseNode(i);
						break;
					case `instance_camera`:
						o.instanceCameras.push(u$1(i.getAttribute(`url`)));
						break;
					case `instance_controller`:
						o.instanceControllers.push(this.parseNodeInstance(i));
						break;
					case `instance_light`:
						o.instanceLights.push(u$1(i.getAttribute(`url`)));
						break;
					case `instance_geometry`:
						o.instanceGeometries.push(this.parseNodeInstance(i));
						break;
					case `instance_node`:
						o.instanceNodes.push(u$1(i.getAttribute(`url`)));
						break;
					case `matrix`:
						s = c$4(i.textContent), o.matrix.multiply(t.fromArray(s).transpose());
						{
							let e = i.getAttribute(`sid`);
							o.transforms[e] = i.nodeName, o.transformData[e] = {
								type: `matrix`,
								array: s
							}, o.transformOrder.push(e);
						}
						break;
					case `translate`:
						s = c$4(i.textContent), a.fromArray(s), o.matrix.multiply(t.makeTranslation(a.x, a.y, a.z));
						{
							let e = i.getAttribute(`sid`);
							o.transforms[e] = i.nodeName, o.transformData[e] = {
								type: `translate`,
								x: s[0],
								y: s[1],
								z: s[2]
							}, o.transformOrder.push(e);
						}
						break;
					case `rotate`:
						s = c$4(i.textContent);
						{
							let e = si.degToRad(s[3]);
							o.matrix.multiply(t.makeRotationAxis(a.fromArray(s), e));
							let r = i.getAttribute(`sid`);
							o.transforms[r] = i.nodeName, o.transformData[r] = {
								type: `rotate`,
								axis: [
									s[0],
									s[1],
									s[2]
								],
								angle: s[3]
							}, o.transformOrder.push(r);
						}
						break;
					case `scale`:
						s = c$4(i.textContent), o.matrix.scale(a.fromArray(s));
						{
							let e = i.getAttribute(`sid`);
							o.transforms[e] = i.nodeName, o.transformData[e] = {
								type: `scale`,
								x: s[0],
								y: s[1],
								z: s[2]
							}, o.transformOrder.push(e);
						}
				}
			}
			return this.hasNode(o.id) ? console.warn(`THREE.ColladaLoader: There is already a node with ID %s. Exclude current node from further processing.`, o.id) : this.library.nodes[o.id] = o, o;
		}
		parseNodeInstance(e) {
			let t = {
				id: u$1(e.getAttribute(`url`)),
				materials: {},
				skeletons: []
			};
			for (let n = 0; n < e.childNodes.length; n++) {
				let r = e.childNodes[n];
				switch (r.nodeName) {
					case `bind_material`:
						let e = r.getElementsByTagName(`instance_material`);
						for (let n = 0; n < e.length; n++) {
							let r = e[n], i = r.getAttribute(`symbol`), a = r.getAttribute(`target`);
							t.materials[i] = u$1(a);
						}
						break;
					case `skeleton`: t.skeletons.push(u$1(r.textContent));
				}
			}
			return t;
		}
		parseVisualScene(e) {
			let t = {
				name: e.getAttribute(`name`),
				children: []
			}, n = o$2(e, `node`);
			for (let e = 0; e < n.length; e++) t.children.push(this.parseNode(n[e]));
			this.library.visualScenes[e.getAttribute(`id`)] = t;
		}
		hasNode(e) {
			return this.library.nodes[e] !== void 0;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/collada/ColladaComposer.js
	var V$3 = class {
		constructor(e, t, n, r) {
			this.library = e, this.collada = t, this.textureLoader = n, this.tgaLoader = r, this.tempColor = new U$3(), this.animations = [], this.kinematics = {}, this.position = new R$3(), this.scale = new R$3(), this.quaternion = new ci(), this.matrix = new V$5(), this.deferredPivotAnimations = /* @__PURE__ */ new Map(), this.transformNodes = /* @__PURE__ */ new Map();
		}
		compose() {
			let e = this.library;
			this.buildLibrary(e.animations, this.buildAnimation.bind(this)), this.buildLibrary(e.clips, this.buildAnimationClip.bind(this)), this.buildLibrary(e.controllers, this.buildController.bind(this)), this.buildLibrary(e.images, this.buildImage.bind(this)), this.buildLibrary(e.effects, this.buildEffect.bind(this)), this.buildLibrary(e.materials, this.buildMaterial.bind(this)), this.buildLibrary(e.cameras, this.buildCamera.bind(this)), this.buildLibrary(e.lights, this.buildLight.bind(this)), this.buildLibrary(e.geometries, this.buildGeometry.bind(this)), this.buildLibrary(e.visualScenes, this.buildVisualScene.bind(this)), this.setupAnimations(), this.setupKinematics();
			let t = this.parseScene(o$2(this.collada, `scene`)[0]);
			return t.animations = this.animations, {
				scene: t,
				animations: this.animations,
				kinematics: this.kinematics
			};
		}
		buildLibrary(e, t) {
			for (let n in e) {
				let r = e[n];
				r.build = t(e[n]);
			}
		}
		getBuild(e, t) {
			return e.build === void 0 && (e.build = t(e)), e.build;
		}
		isEmpty(e) {
			return Object.keys(e).length === 0;
		}
		buildAnimation(e) {
			let t = [], n = e.channels, r = e.samplers, i = e.sources, a = this.aggregateAnimationChannels(n, r, i);
			for (let [e, n] of a) {
				let r = this.library.nodes[e];
				if (r) {
					if (this.hasPivotTransforms(r)) this.collectDeferredPivotAnimation(e, n);
					else {
						let i = this.getNode(e), a = !1;
						for (let [e, o] of n) {
							let n = r.transforms[e], s = r.transformData[e];
							switch (n) {
								case `matrix`:
									this.buildMatrixTracks(i, o, r, t);
									break;
								case `translate`:
									this.buildTranslateTrack(i, o, s, t);
									break;
								case `rotate`:
									a ||= (this.buildRotateTrack(i, e, o, s, r, t), !0);
									break;
								case `scale`: this.buildScaleTrack(i, o, s, t);
							}
						}
					}
				}
			}
			return t;
		}
		collectDeferredPivotAnimation(e, t) {
			this.deferredPivotAnimations.has(e) === !1 && this.deferredPivotAnimations.set(e, /* @__PURE__ */ new Map());
			let n = this.deferredPivotAnimations.get(e);
			for (let [e, r] of t) n.has(e) === !1 && n.set(e, Object.create(null)), Object.assign(n.get(e), r);
		}
		hasPivotTransforms(e) {
			for (let t of [
				`rotatePivot`,
				`rotatePivotInverse`,
				`rotatePivotTranslation`,
				`scalePivot`,
				`scalePivotInverse`,
				`scalePivotTranslation`
			]) if (e.transforms[t] !== void 0) return !0;
			return !1;
		}
		getAnimation(e) {
			return this.getBuild(this.library.animations[e], this.buildAnimation.bind(this));
		}
		aggregateAnimationChannels(e, t, n) {
			let r = /* @__PURE__ */ new Map();
			for (let i in e) {
				if (!e.hasOwnProperty(i)) continue;
				let a = e[i], o = t[a.sampler], s = o.inputs.INPUT, c = o.inputs.OUTPUT, l = n[s], u = n[c], d = o.inputs.INTERPOLATION, f = o.inputs.IN_TANGENT, p = o.inputs.OUT_TANGENT, m = d ? n[d] : null, h = f ? n[f] : null, g = p ? n[p] : null, _ = a.id, v = a.sid, y = a.member || `default`;
				r.has(_) === !1 && r.set(_, /* @__PURE__ */ new Map());
				let b = r.get(_);
				b.has(v) === !1 && b.set(v, Object.create(null)), b.get(v)[y] = {
					times: l.array,
					values: u.array,
					stride: u.stride,
					arraySyntax: a.arraySyntax,
					indices: a.indices,
					interpolation: m ? m.array : null,
					inTangent: h ? h.array : null,
					outTangent: g ? g.array : null,
					inTangentStride: h ? h.stride : 0,
					outTangentStride: g ? g.stride : 0
				};
			}
			return r;
		}
		buildMatrixTracks(e, t, n, r) {
			let i = n.matrix.clone().transpose(), a = /* @__PURE__ */ new Map();
			for (let e in t) {
				let n = t[e], r = n.times, i = n.values, o = n.stride;
				for (let e = 0, t = r.length; e < t; e++) {
					let t = r[e], s = e * o;
					a.has(t) === !1 && a.set(t, {});
					let c = a.get(t);
					if (n.arraySyntax === !0) {
						let e = n.indices[0] + 4 * n.indices[1];
						c[e] = i[s];
					} else for (let e = 0; e < o; e++) c[e] = i[s + e];
				}
			}
			let o = this.prepareAnimationData(a, i), s = {
				name: e.uuid,
				keyframes: o
			};
			this.createKeyframeTracks(s, r);
		}
		buildTranslateTrack(e, t, n, r) {
			if (t.default && t.default.stride === 3) {
				let n = t.default, i = Array.from(n.times), a = Array.from(n.values), o = new Dd(e.uuid + `.position`, i, a), s = this.getInterpolationInfo(t);
				this.applyInterpolation(o, s, t), r.push(o);
				return;
			}
			let i = this.getTimesForAllAxes(t);
			if (i.length === 0) return;
			let a = [], o = this.getInterpolationInfo(t);
			for (let e = 0; e < i.length; e++) {
				let r = i[e], o = this.getValueAtTime(t.X, r, n.x), s = this.getValueAtTime(t.Y, r, n.y), c = this.getValueAtTime(t.Z, r, n.z);
				a.push(o, s, c);
			}
			let s = new Dd(e.uuid + `.position`, i, a);
			this.applyInterpolation(s, o), r.push(s);
		}
		buildRotateTrack(e, t, n, r, i, a) {
			let o = n.ANGLE || n.default;
			if (!o) return;
			let s = Array.from(o.times);
			if (s.length === 0) return;
			let c = [];
			for (let e of i.transformOrder) if (i.transforms[e] === `rotate`) {
				let t = i.transformData[e];
				c.push({
					sid: e,
					axis: new R$3(t.axis[0], t.axis[1], t.axis[2]),
					defaultAngle: t.angle
				});
			}
			let l = new ci(), u = new ci(), d = new ci(), f = [], p = this.getInterpolationInfo(n);
			for (let e = 0; e < s.length; e++) {
				let n = s[e];
				l.identity();
				for (let e of c) {
					let r;
					r = e.sid === t ? this.getValueAtTime(o, n, e.defaultAngle) : e.defaultAngle;
					let i = si.degToRad(r);
					d.setFromAxisAngle(e.axis, i), l.multiply(d);
				}
				e > 0 && u.dot(l) < 0 && (l.x = -l.x, l.y = -l.y, l.z = -l.z, l.w = -l.w), u.copy(l), f.push(l.x, l.y, l.z, l.w);
			}
			let m = new Td(e.uuid + `.quaternion`, s, f);
			this.applyInterpolation(m, p), a.push(m);
		}
		buildScaleTrack(e, t, n, r) {
			if (t.default && t.default.stride === 3) {
				let n = t.default, i = Array.from(n.times), a = Array.from(n.values), o = new Dd(e.uuid + `.scale`, i, a), s = this.getInterpolationInfo(t);
				this.applyInterpolation(o, s, t), r.push(o);
				return;
			}
			let i = this.getTimesForAllAxes(t);
			if (i.length === 0) return;
			let a = [], o = this.getInterpolationInfo(t);
			for (let e = 0; e < i.length; e++) {
				let r = i[e], o = this.getValueAtTime(t.X, r, n.x), s = this.getValueAtTime(t.Y, r, n.y), c = this.getValueAtTime(t.Z, r, n.z);
				a.push(o, s, c);
			}
			let s = new Dd(e.uuid + `.scale`, i, a);
			this.applyInterpolation(s, o), r.push(s);
		}
		getTimesForAllAxes(e) {
			let t = [];
			return e.X && (t = t.concat(Array.from(e.X.times))), e.Y && (t = t.concat(Array.from(e.Y.times))), e.Z && (t = t.concat(Array.from(e.Z.times))), e.ANGLE && (t = t.concat(Array.from(e.ANGLE.times))), e.default && (t = t.concat(Array.from(e.default.times))), t = [...new Set(t)].sort((e, t) => e - t), t;
		}
		getValueAtTime(e, t, n) {
			if (!e) return n;
			let r = e.times, i = e.values, a = e.interpolation;
			for (let n = 0; n < r.length; n++) {
				if (r[n] === t) return i[n];
				if (r[n] > t) {
					if (n === 0) return i[0];
					let o = n - 1, s = n, c = r[o], l = r[s], u = i[o], d = i[s], f = a ? a[o] : `LINEAR`;
					return f === `STEP` ? u : f === `BEZIER` && e.inTangent && e.outTangent ? this.evaluateBezierComponent(e, o, s, c, l, t) : u + (t - c) / (l - c) * (d - u);
				}
			}
			return i[i.length - 1];
		}
		evaluateBezierComponent(e, t, n, r, i, a) {
			let o = e.values, s = e.inTangent, c = e.outTangent, l = e.inTangentStride || 1, u = o[t], d = o[n], f, p, m, h;
			l === 2 ? (f = c[t * 2], p = c[t * 2 + 1], m = s[n * 2], h = s[n * 2 + 1]) : (f = r + (i - r) / 3, p = c[t], m = i - (i - r) / 3, h = s[n]);
			let g = (a - r) / (i - r);
			for (let e = 0; e < 8; e++) {
				let e = g * g, t = e * g, n = 1 - g, o = n * n, s = o * n * r + 3 * o * g * f + 3 * n * e * m + t * i, c = 3 * o * (f - r) + 6 * n * g * (m - f) + 3 * e * (i - m);
				if (Math.abs(c) < 1e-10) break;
				let l = s - a;
				if (Math.abs(l) < 1e-10) break;
				g -= l / c, g = Math.max(0, Math.min(1, g));
			}
			let _ = g * g, v = _ * g, y = 1 - g, b = y * y;
			return b * y * u + 3 * b * g * p + 3 * y * _ * h + v * d;
		}
		getInterpolationInfo(e) {
			let t = [
				`X`,
				`Y`,
				`Z`,
				`ANGLE`,
				`default`
			], n = null, r = !0;
			for (let i of t) {
				let t = e[i];
				if (!t || !t.interpolation) continue;
				let a = t.interpolation;
				for (let e = 0; e < a.length; e++) {
					let t = a[e];
					n === null ? n = t : t !== n && (r = !1);
				}
			}
			return {
				type: n || `LINEAR`,
				uniform: r
			};
		}
		applyInterpolation(e, t, n = null) {
			if (t.type === `STEP` && t.uniform) e.setInterpolation(nn);
			else if (t.type === `BEZIER` && t.uniform && n) {
				let t = n.default;
				t && t.inTangent && t.outTangent && (e.setInterpolation(2303), e.settings = {
					inTangents: new Float32Array(t.inTangent),
					outTangents: new Float32Array(t.outTangent)
				});
			}
		}
		prepareAnimationData(e, t) {
			let n = [];
			for (let [t, r] of e) n.push({
				time: parseFloat(t),
				value: r
			});
			n.sort((e, t) => e.time - t.time);
			for (let e = 0; e < 16; e++) this.transformAnimationData(n, e, t.elements[e]);
			return n;
		}
		createKeyframeTracks(e, t) {
			let n = e.keyframes, r = e.name, i = [], a = [], o = [], s = [], c = this.position, l = this.quaternion, u = this.scale, d = this.matrix;
			for (let e = 0, t = n.length; e < t; e++) {
				let t = n[e], r = t.time, f = t.value;
				d.fromArray(f).transpose(), d.decompose(c, l, u), i.push(r), a.push(c.x, c.y, c.z), o.push(l.x, l.y, l.z, l.w), s.push(u.x, u.y, u.z);
			}
			return a.length > 0 && t.push(new Dd(r + `.position`, i, a)), o.length > 0 && t.push(new Td(r + `.quaternion`, i, o)), s.length > 0 && t.push(new Dd(r + `.scale`, i, s)), t;
		}
		transformAnimationData(e, t, n) {
			let r, i = !0, a, o;
			for (a = 0, o = e.length; a < o; a++) r = e[a], r.value[t] === void 0 ? r.value[t] = null : i = !1;
			if (i === !0) for (a = 0, o = e.length; a < o; a++) r = e[a], r.value[t] = n;
			else this.createMissingKeyframes(e, t);
		}
		createMissingKeyframes(e, t) {
			let n, r;
			for (let i = 0, a = e.length; i < a; i++) {
				let a = e[i];
				if (a.value[t] === null) {
					if (n = this.getPrev(e, i, t), r = this.getNext(e, i, t), n === null) {
						a.value[t] = r.value[t];
						continue;
					}
					if (r === null) {
						a.value[t] = n.value[t];
						continue;
					}
					this.interpolate(a, n, r, t);
				}
			}
		}
		getPrev(e, t, n) {
			for (; t >= 0;) {
				let r = e[t];
				if (r.value[n] !== null) return r;
				t--;
			}
			return null;
		}
		getNext(e, t, n) {
			for (; t < e.length;) {
				let r = e[t];
				if (r.value[n] !== null) return r;
				t++;
			}
			return null;
		}
		interpolate(e, t, n, r) {
			n.time - t.time === 0 ? e.value[r] = t.value[r] : e.value[r] = (e.time - t.time) * (n.value[r] - t.value[r]) / (n.time - t.time) + t.value[r];
		}
		buildAnimationClip(e) {
			let n = [], r = e.name, i = e.end - e.start || -1, a = e.animations;
			for (let e = 0, t = a.length; e < t; e++) {
				let t = this.getAnimation(a[e]);
				for (let e = 0, r = t.length; e < r; e++) n.push(t[e]);
			}
			return new Od(r, i, n);
		}
		getAnimationClip(e) {
			return this.getBuild(this.library.clips[e], this.buildAnimationClip.bind(this));
		}
		buildController(e) {
			let t = { id: e.id }, n = this.library.geometries[t.id];
			return e.skin !== void 0 && (t.skin = this.buildSkin(e.skin), n.sources.skinIndices = t.skin.indices, n.sources.skinWeights = t.skin.weights), t;
		}
		buildSkin(e) {
			let t = {
				joints: [],
				indices: {
					array: [],
					stride: 4
				},
				weights: {
					array: [],
					stride: 4
				}
			}, n = e.sources, r = e.vertexWeights, i = r.vcount, a = r.v, o = r.inputs.JOINT.offset, s = r.inputs.WEIGHT.offset, c = e.sources[e.joints.inputs.JOINT], l = e.sources[e.joints.inputs.INV_BIND_MATRIX], u = n[r.inputs.WEIGHT.id].array, d = 0, f, p, m;
			for (f = 0, m = i.length; f < m; f++) {
				let e = i[f], n = [];
				for (p = 0; p < e; p++) {
					let e = a[d + o], t = u[a[d + s]];
					n.push({
						index: e,
						weight: t
					}), d += 2;
				}
				for (n.sort(h), p = 0; p < 4; p++) {
					let e = n[p];
					e === void 0 ? (t.indices.array.push(0), t.weights.array.push(0)) : (t.indices.array.push(e.index), t.weights.array.push(e.weight));
				}
			}
			for (t.bindMatrix = e.bindShapeMatrix ? new V$5().fromArray(e.bindShapeMatrix).transpose() : new V$5().identity(), f = 0, m = c.array.length; f < m; f++) {
				let e = c.array[f], n = new V$5().fromArray(l.array, f * l.stride).transpose();
				t.joints.push({
					name: e,
					boneInverse: n
				});
			}
			return t;
			function h(e, t) {
				return t.weight - e.weight;
			}
		}
		getController(e) {
			return this.getBuild(this.library.controllers[e], this.buildController.bind(this));
		}
		buildImage(e) {
			return e.build === void 0 ? e.init_from : e.build;
		}
		getImage(e) {
			let t = this.library.images[e];
			return t === void 0 ? (console.warn(`THREE.ColladaLoader: Couldn't find image with ID:`, e), null) : this.getBuild(t, this.buildImage.bind(this));
		}
		buildEffect(e) {
			return e;
		}
		getEffect(e) {
			return this.getBuild(this.library.effects[e], this.buildEffect.bind(this));
		}
		getTextureLoader(e) {
			let t, n = e.slice((e.lastIndexOf(`.`) - 1 >>> 0) + 2);
			switch (n = n.toLowerCase(), n) {
				case `tga`:
					t = this.tgaLoader;
					break;
				default: t = this.textureLoader;
			}
			return t;
		}
		buildMaterial(e) {
			let t = this.getEffect(e.url), n = t.profile.technique, r;
			switch (n.type) {
				case `phong`:
				case `blinn`:
					r = new Ju();
					break;
				case `lambert`:
					r = new Zu();
					break;
				default: r = new Xo();
			}
			r.name = e.name || ``;
			let a = this;
			function s(e, n = null) {
				let r = t.profile.samplers[e.id], o = null;
				if (r !== void 0) {
					let e = t.profile.surfaces[r.source];
					o = a.getImage(e.init_from);
				} else console.warn(`THREE.ColladaLoader: Undefined sampler. Access image directly (see #12530).`), o = a.getImage(e.id);
				if (o !== null) {
					let t = a.getTextureLoader(o);
					if (t !== void 0) {
						let r = t.load(o), s = e.extra;
						if (s !== void 0 && s.technique !== void 0 && a.isEmpty(s.technique) === !1) {
							let e = s.technique;
							r.wrapS = e.wrapU ? Pe : Fe$1, r.wrapT = e.wrapV ? Pe : Fe$1, r.offset.set(e.offsetU || 0, e.offsetV || 0), r.repeat.set(e.repeatU || 1, e.repeatV || 1);
						} else r.wrapS = Pe, r.wrapT = Pe;
						return n !== null && (r.colorSpace = n), r;
					}
					return console.warn(`THREE.ColladaLoader: Loader for texture %s not found.`, o), null;
				}
				return console.warn(`THREE.ColladaLoader: Couldn't create texture with ID:`, e.id), null;
			}
			let l = n.parameters;
			for (let e in l) {
				let t = l[e];
				switch (e) {
					case `diffuse`:
						t.color && r.color.fromArray(t.color), t.texture && (r.map = s(t.texture, "srgb"));
						break;
					case `specular`:
						t.color && r.specular && r.specular.fromArray(t.color), t.texture && (r.specularMap = s(t.texture));
						break;
					case `bump`:
						t.texture && (r.normalMap = s(t.texture));
						break;
					case `ambient`:
						t.texture && (r.lightMap = s(t.texture, "srgb"));
						break;
					case `shininess`:
						t.float && r.shininess && (r.shininess = t.float);
						break;
					case `emission`: t.color && r.emissive && r.emissive.fromArray(t.color), t.texture && (r.emissiveMap = s(t.texture, "srgb"));
				}
			}
			gi.colorSpaceToWorking(r.color, Sn), r.specular && gi.colorSpaceToWorking(r.specular, "srgb"), r.emissive && gi.colorSpaceToWorking(r.emissive, "srgb");
			let d = l.transparent, f = l.transparency;
			if (f === void 0 && d && (f = { float: 1 }), d === void 0 && f && (d = {
				opaque: `A_ONE`,
				data: { color: [
					1,
					1,
					1,
					1
				] }
			}), d && f) {
				if (d.data.texture) r.transparent = !0;
				else {
					let e = d.data.color;
					switch (d.opaque) {
						case `A_ONE`:
							r.opacity = e[3] * f.float;
							break;
						case `RGB_ZERO`:
							r.opacity = 1 - e[0] * f.float;
							break;
						case `A_ZERO`:
							r.opacity = 1 - e[3] * f.float;
							break;
						case `RGB_ONE`:
							r.opacity = e[0] * f.float;
							break;
						default: console.warn(`THREE.ColladaLoader: Invalid opaque type "%s" of transparent tag.`, d.opaque);
					}
					r.opacity < 1 && (r.transparent = !0);
				}
			}
			if (n.extra !== void 0 && n.extra.technique !== void 0) {
				let e = n.extra.technique;
				for (let t in e) {
					let n = e[t];
					switch (t) {
						case `double_sided`:
							r.side = n === 1 ? 2 : 0;
							break;
						case `bump`: r.normalMap = s(n.texture), r.normalScale = new L$2(1, 1);
					}
				}
			}
			return r;
		}
		getMaterial(e) {
			return this.getBuild(this.library.materials[e], this.buildMaterial.bind(this));
		}
		buildCamera(e) {
			let t;
			switch (e.optics.technique) {
				case `perspective`:
					let n = e.optics.parameters.yfov, r = e.optics.parameters.xfov, i = e.optics.parameters.aspect_ratio;
					n === void 0 && r !== void 0 && i !== void 0 && (n = si.radToDeg(2 * Math.atan(Math.tan(si.degToRad(r) / 2) / i))), t = new of(n, i, e.optics.parameters.znear, e.optics.parameters.zfar);
					break;
				case `orthographic`:
					let a = e.optics.parameters.ymag, o = e.optics.parameters.xmag, s = e.optics.parameters.aspect_ratio;
					o = o === void 0 ? a * s : o, a = a === void 0 ? o / s : a, o *= .5, a *= .5, t = new df(-o, o, a, -a, e.optics.parameters.znear, e.optics.parameters.zfar);
					break;
				default: t = new of();
			}
			return t.name = e.name || ``, t;
		}
		getCamera(e) {
			let t = this.library.cameras[e];
			return t === void 0 ? (console.warn(`THREE.ColladaLoader: Couldn't find camera with ID:`, e), null) : this.getBuild(t, this.buildCamera.bind(this));
		}
		buildLight(t) {
			let n;
			switch (t.technique) {
				case `directional`:
					n = new pf();
					break;
				case `point`:
					n = new uf();
					break;
				case `spot`:
					n = new cf();
					break;
				case `ambient`: n = new mf();
			}
			return t.parameters.color && n.color.copy(t.parameters.color), t.parameters.distance && (n.distance = t.parameters.distance), t.parameters.falloffAngle && (n.angle = si.degToRad(t.parameters.falloffAngle)), n;
		}
		getLight(e) {
			let t = this.library.lights[e];
			return t === void 0 ? (console.warn(`THREE.ColladaLoader: Couldn't find light with ID:`, e), null) : this.getBuild(t, this.buildLight.bind(this));
		}
		groupPrimitives(e) {
			let t = {};
			for (let n = 0; n < e.length; n++) {
				let r = e[n];
				t[r.type] === void 0 && (t[r.type] = []), t[r.type].push(r);
			}
			return t;
		}
		checkUVCoordinates(e) {
			let t = 0;
			for (let n = 0, r = e.length; n < r; n++) e[n].hasUV === !0 && t++;
			t > 0 && t < e.length && (e.uvsNeedsFix = !0);
		}
		buildGeometry(e) {
			let t = {}, n = e.sources, r = e.vertices, i = e.primitives;
			if (i.length === 0) return {};
			let a = this.groupPrimitives(i);
			for (let e in a) {
				let i = a[e];
				this.checkUVCoordinates(i), t[e] = this.buildGeometryType(i, n, r);
			}
			return t;
		}
		buildGeometryType(e, t, n) {
			let i = {}, a = {
				array: [],
				stride: 0
			}, o = {
				array: [],
				stride: 0
			}, s = {
				array: [],
				stride: 0
			}, c = {
				array: [],
				stride: 0
			}, u = {
				array: [],
				stride: 0
			}, d = {
				array: [],
				stride: 4
			}, f = {
				array: [],
				stride: 4
			}, p = new J$3(), m = [], h = 0;
			for (let r = 0; r < e.length; r++) {
				let i = e[r], l = i.inputs, g = 0;
				switch (i.type) {
					case `lines`:
					case `linestrips`:
						g = i.count * 2;
						break;
					case `triangles`:
						g = i.count * 3;
						break;
					case `polygons`:
					case `polylist`:
						for (let e = 0; e < i.count; e++) {
							let t = i.vcount[e];
							switch (t) {
								case 3:
									g += 3;
									break;
								case 4:
									g += 6;
									break;
								default: g += (t - 2) * 3;
							}
						}
						break;
					default: console.warn(`THREE.ColladaLoader: Unknown primitive type:`, i.type);
				}
				p.addGroup(h, g, r), h += g, i.material && m.push(i.material), i.positionSource = t[n.POSITION], i.positionOffset = l.VERTEX.offset;
				for (let r in l) {
					let p = l[r];
					switch (r) {
						case `VERTEX`:
							for (let r in n) {
								let l = n[r];
								switch (r) {
									case `POSITION`:
										let n = a.array.length;
										if (this.buildGeometryData(i, t[l], p.offset, a.array), a.stride = t[l].stride, t.skinWeights && t.skinIndices && (this.buildGeometryData(i, t.skinIndices, p.offset, d.array), this.buildGeometryData(i, t.skinWeights, p.offset, f.array)), i.hasUV === !1 && e.uvsNeedsFix === !0) {
											let e = (a.array.length - n) / a.stride;
											for (let t = 0; t < e; t++) s.array.push(0, 0);
										}
										break;
									case `NORMAL`:
										this.buildGeometryData(i, t[l], p.offset, o.array), o.stride = t[l].stride;
										break;
									case `COLOR`:
										this.buildGeometryData(i, t[l], p.offset, u.array, !0), u.stride = t[l].stride;
										break;
									case `TEXCOORD`:
										this.buildGeometryData(i, t[l], p.offset, s.array), s.stride = t[l].stride;
										break;
									case `TEXCOORD1`:
										this.buildGeometryData(i, t[l], p.offset, c.array), s.stride = t[l].stride;
										break;
									default: console.warn(`THREE.ColladaLoader: Semantic "%s" not handled in geometry build process.`, r);
								}
							}
							break;
						case `NORMAL`:
							this.buildGeometryData(i, t[p.id], p.offset, o.array), o.stride = t[p.id].stride;
							break;
						case `COLOR`:
							this.buildGeometryData(i, t[p.id], p.offset, u.array, !0), u.stride = t[p.id].stride;
							break;
						case `TEXCOORD`:
							this.buildGeometryData(i, t[p.id], p.offset, s.array), s.stride = t[p.id].stride;
							break;
						case `TEXCOORD1`: this.buildGeometryData(i, t[p.id], p.offset, c.array), c.stride = t[p.id].stride;
					}
				}
			}
			return a.array.length > 0 && p.setAttribute(`position`, new K$2(a.array, a.stride)), o.array.length > 0 && p.setAttribute(`normal`, new K$2(o.array, o.stride)), u.array.length > 0 && p.setAttribute(`color`, new K$2(u.array, u.stride)), s.array.length > 0 && p.setAttribute(`uv`, new K$2(s.array, s.stride)), c.array.length > 0 && p.setAttribute(`uv1`, new K$2(c.array, c.stride)), d.array.length > 0 && p.setAttribute(`skinIndex`, new K$2(d.array, d.stride)), f.array.length > 0 && p.setAttribute(`skinWeight`, new K$2(f.array, f.stride)), i.data = p, i.type = e[0].type, i.materialKeys = m, i;
		}
		buildGeometryData(e, t, n, r, i = !1) {
			let a = e.p, o = e.stride, s = e.vcount, c = e.positionSource, l = e.positionOffset, u = this.tempColor;
			function d(e) {
				let t = a[e + n] * p, o = t + p;
				for (; t < o; t++) r.push(f[t]);
				if (i) {
					let e = r.length - p;
					u.setRGB(r[e + 0], r[e + 1], r[e + 2], Sn), r[e + 0] = u.r, r[e + 1] = u.g, r[e + 2] = u.b;
				}
			}
			let f = t.array, p = t.stride;
			if (e.vcount !== void 0) {
				let e = 0;
				for (let t = 0, n = s.length; t < n; t++) {
					let n = s[t];
					if (n === 4) {
						let t = e + o * 0, n = e + o * 1, r = e + o * 2, i = e + o * 3;
						d(t), d(n), d(i), d(n), d(r), d(i);
					} else if (n === 3) {
						let t = e + o * 0, n = e + o * 1, r = e + o * 2;
						d(t), d(n), d(r);
					} else if (n > 4) {
						let t = [];
						for (let r = 0; r < n; r++) {
							let n = a[e + o * r + l] * c.stride, i = c.array[n], s = c.array[n + 1], u = c.array[n + 2];
							t.push(new R$3(i, s, u));
						}
						let r = new R$3(), i = new ja();
						i.a = t[0], i.b = t[1], i.c = t[2], i.getNormal(r);
						let s = [];
						if (Math.abs(r.x) > Math.abs(r.y) && Math.abs(r.x) > Math.abs(r.z)) for (let e = 0; e < n; e++) s.push(new L$2(t[e].y, t[e].z));
						else if (Math.abs(r.y) > Math.abs(r.z)) for (let e = 0; e < n; e++) s.push(new L$2(t[e].x, t[e].z));
						else for (let e = 0; e < n; e++) s.push(new L$2(t[e].x, t[e].y));
						let u = mu.isClockWise(s);
						u === !0 && s.reverse();
						let f = mu.triangulateShape(s, []);
						for (let t = 0; t < f.length; t++) {
							let r = f[t], i, a, s;
							u === !1 ? (i = r[0], a = r[1], s = r[2]) : (i = n - 1 - r[0], a = n - 1 - r[2], s = n - 1 - r[1]);
							let c = e + o * i, l = e + o * a, p = e + o * s;
							d(c), d(l), d(p);
						}
					}
					e += o * n;
				}
			} else for (let e = 0, t = a.length; e < t; e += o) d(e);
		}
		getGeometry(e) {
			return this.getBuild(this.library.geometries[e], this.buildGeometry.bind(this));
		}
		buildKinematicsModel(e) {
			return e.build === void 0 ? e : e.build;
		}
		getKinematicsModel(e) {
			return this.getBuild(this.library.kinematicsModels[e], this.buildKinematicsModel.bind(this));
		}
		buildKinematicsScene(e) {
			return e.build === void 0 ? e : e.build;
		}
		getKinematicsScene(e) {
			return this.getBuild(this.library.kinematicsScenes[e], this.buildKinematicsScene.bind(this));
		}
		setupKinematics() {
			let e = Object.keys(this.library.kinematicsModels)[0], t = Object.keys(this.library.kinematicsScenes)[0], n = Object.keys(this.library.visualScenes)[0];
			if (e === void 0 || t === void 0) return;
			let r = this.getKinematicsModel(e), i = this.getKinematicsScene(t), a = this.getVisualScene(n), o = i.bindJointAxis, s = {}, c = this.collada, l = this;
			for (let e = 0, t = o.length; e < t; e++) {
				let t = o[e], n = c.querySelector(`[sid="` + t.target + `"]`);
				if (n) {
					let e = n.parentElement;
					u(t.jointIndex, e);
				}
			}
			function u(e, t) {
				let n = t.getAttribute(`name`), i = r.joints[e], o = l.buildTransformList(t);
				a.traverse(function(t) {
					t.name === n && (s[e] = {
						object: t,
						transforms: o,
						joint: i,
						position: i.zeroPosition
					});
				});
			}
			let d = new V$5(), f = this.matrix;
			this.kinematics = {
				joints: r && r.joints,
				getJointValue: function(e) {
					let t = s[e];
					if (t) return t.position;
					console.warn(`THREE.ColladaLoader: Joint ` + e + ` doesn't exist.`);
				},
				setJointValue: function(e, t) {
					let n = s[e];
					if (n) {
						let r = n.joint;
						if (t > r.limits.max || t < r.limits.min) console.warn(`THREE.ColladaLoader: Joint ` + e + ` value ` + t + ` outside of limits (min: ` + r.limits.min + `, max: ` + r.limits.max + `).`);
						else if (r.static) console.warn(`THREE.ColladaLoader: Joint ` + e + ` is static.`);
						else {
							let i = n.object, a = r.axis, o = n.transforms;
							f.identity();
							for (let n = 0; n < o.length; n++) {
								let i = o[n];
								if (i.sid && i.sid.indexOf(e) !== -1) switch (r.type) {
									case `revolute`:
										f.multiply(d.makeRotationAxis(a, si.degToRad(t)));
										break;
									case `prismatic`:
										f.multiply(d.makeTranslation(a.x * t, a.y * t, a.z * t));
										break;
									default: console.warn(`THREE.ColladaLoader: Unknown joint type: ` + r.type);
								}
								else switch (i.type) {
									case `matrix`:
										f.multiply(i.obj);
										break;
									case `translate`:
										f.multiply(d.makeTranslation(i.obj.x, i.obj.y, i.obj.z));
										break;
									case `scale`:
										f.scale(i.obj);
										break;
									case `rotate`: f.multiply(d.makeRotationAxis(i.obj, i.angle));
								}
							}
							i.matrix.copy(f), i.matrix.decompose(i.position, i.quaternion, i.scale), s[e].position = t;
						}
					} else console.warn(`THREE.ColladaLoader: Joint ` + e + ` does not exist.`);
				}
			};
		}
		buildTransformList(e) {
			let t = [], n = this.collada.querySelector(`[id="` + e.id + `"]`);
			for (let e = 0; e < n.childNodes.length; e++) {
				let r = n.childNodes[e];
				if (r.nodeType !== 1) continue;
				let i, a;
				switch (r.nodeName) {
					case `matrix`:
						i = c$4(r.textContent);
						let e = new V$5().fromArray(i).transpose();
						t.push({
							sid: r.getAttribute(`sid`),
							type: r.nodeName,
							obj: e
						});
						break;
					case `translate`:
					case `scale`:
						i = c$4(r.textContent), a = new R$3().fromArray(i), t.push({
							sid: r.getAttribute(`sid`),
							type: r.nodeName,
							obj: a
						});
						break;
					case `rotate`:
						i = c$4(r.textContent), a = new R$3().fromArray(i);
						let n = si.degToRad(i[3]);
						t.push({
							sid: r.getAttribute(`sid`),
							type: r.nodeName,
							obj: a,
							angle: n
						});
				}
			}
			return t;
		}
		buildSkeleton(e, t) {
			let n = [], r = [], i, a, o;
			for (i = 0; i < e.length; i++) {
				let r = e[i], a;
				if (this.hasNode(r)) a = this.getNode(r), this.buildBoneHierarchy(a, t, n);
				else if (this.hasVisualScene(r)) {
					let e = this.library.visualScenes[r].children;
					for (let r = 0; r < e.length; r++) {
						let i = e[r];
						if (i.type === `JOINT`) {
							let e = this.getNode(i.id);
							this.buildBoneHierarchy(e, t, n);
						}
					}
				} else console.error(`THREE.ColladaLoader: Unable to find root bone of skeleton with ID:`, r);
			}
			for (i = 0; i < t.length; i++) for (a = 0; a < n.length; a++) if (o = n[a], o.bone.name === t[i].name) {
				r[i] = o, o.processed = !0;
				break;
			}
			for (i = 0; i < n.length; i++) o = n[i], o.processed === !1 && (r.push(o), o.processed = !0);
			let s = [], c = [];
			for (i = 0; i < r.length; i++) o = r[i], s.push(o.bone), c.push(o.boneInverse);
			return new js(s, c);
		}
		buildBoneHierarchy(e, t, n) {
			e.traverse(function(e) {
				if (e.isBone === !0) {
					let r;
					for (let n = 0; n < t.length; n++) {
						let i = t[n];
						if (i.name === e.name) {
							r = i.boneInverse;
							break;
						}
					}
					r === void 0 && (r = new V$5()), n.push({
						bone: e,
						boneInverse: r,
						processed: !1
					});
				}
			});
		}
		buildNode(e) {
			let t = [], r = e.matrix, i = e.nodes, a = e.type, o = e.instanceCameras, s = e.instanceControllers, c = e.instanceLights, l = e.instanceGeometries, u = e.instanceNodes;
			for (let e = 0, n = i.length; e < n; e++) t.push(this.getNode(i[e]));
			for (let e = 0, n = o.length; e < n; e++) {
				let n = this.getCamera(o[e]);
				n !== null && t.push(n.clone());
			}
			for (let e = 0, n = s.length; e < n; e++) {
				let n = s[e], r = this.getController(n.id), i = this.getGeometry(r.id), a = this.buildObjects(i, n.materials);
				if (r.skin !== void 0) {
					let e = this.buildSkeleton(n.skeletons, r.skin.joints);
					for (let t = 0, n = a.length; t < n; t++) {
						let n = a[t];
						n.isSkinnedMesh && (n.bind(e, r.skin.bindMatrix), n.normalizeSkinWeights());
					}
				}
				t.push(...a);
			}
			for (let e = 0, n = c.length; e < n; e++) {
				let n = this.getLight(c[e]);
				n !== null && t.push(n.clone());
			}
			for (let e = 0, n = l.length; e < n; e++) {
				let n = l[e], r = this.getGeometry(n.id), i = this.buildObjects(r, n.materials);
				for (let e = 0, n = i.length; e < n; e++) t.push(i[e]);
			}
			for (let e = 0, n = u.length; e < n; e++) t.push(this.getNode(u[e]).clone());
			let f;
			if (i.length === 0 && t.length === 1) f = t[0];
			else {
				f = a === `JOINT` ? new Ds() : new sa();
				for (let e = 0; e < t.length; e++) f.add(t[e]);
			}
			return f.name = a === `JOINT` ? e.sid : e.name, a !== `JOINT` && this.hasPivotTransforms(e) ? this.wrapWithTransformHierarchy(f, e) : (f.matrix.copy(r), f.matrix.decompose(f.position, f.quaternion, f.scale), f);
		}
		wrapWithTransformHierarchy(e, t) {
			let n = t.id, r = /* @__PURE__ */ new Map();
			this.transformNodes.set(n, r);
			let i = t.transformOrder, a = t.transformData, o = new sa();
			o.name = t.name;
			let s = o;
			for (let e = 0; e < i.length; e++) {
				let n = i[e], o = a[n], c = new sa();
				switch (c.name = t.name + `_` + n, o.type) {
					case `translate`:
						c.position.set(o.x, o.y, o.z);
						break;
					case `rotate`: {
						let e = new R$3(o.axis[0], o.axis[1], o.axis[2]), t = si.degToRad(o.angle);
						c.quaternion.setFromAxisAngle(e, t), c.userData.rotationAxis = e;
						break;
					}
					case `scale`:
						c.scale.set(o.x, o.y, o.z);
						break;
					case `matrix`: new V$5().fromArray(o.array).transpose().decompose(c.position, c.quaternion, c.scale);
				}
				r.set(n, c), s.add(c), s = c;
			}
			return s.add(e), o;
		}
		resolveMaterialBinding(e, t) {
			let n = [];
			for (let r = 0, i = e.length; r < i; r++) {
				let i = t[e[r]];
				i === void 0 ? (console.warn(`THREE.ColladaLoader: Material with key %s not found. Apply fallback material.`, e[r]), n.push(this.fallbackMaterial)) : n.push(this.getMaterial(i));
			}
			return n;
		}
		get fallbackMaterial() {
			return this._fallbackMaterial === void 0 && (this._fallbackMaterial = new Xo({
				name: Fd.DEFAULT_MATERIAL_NAME,
				color: 16711935
			})), this._fallbackMaterial;
		}
		buildObjects(e, t) {
			let n = [];
			for (let r in e) {
				let i = e[r], a = this.resolveMaterialBinding(i.materialKeys, t);
				if (a.length === 0 && (r === `lines` || r === `linestrips` ? a.push(new pc()) : a.push(new Ju())), r === `lines` || r === `linestrips`) for (let e = 0, t = a.length; e < t; e++) {
					let t = a[e];
					if (t.isMeshPhongMaterial === !0 || t.isMeshLambertMaterial === !0) {
						let n = new pc();
						n.color.copy(t.color), n.opacity = t.opacity, n.transparent = t.transparent, a[e] = n;
					}
				}
				let o = i.data.attributes.skinIndex !== void 0, s = a.length === 1 ? a[0] : a, c;
				switch (r) {
					case `lines`:
						c = new Tc(i.data, s);
						break;
					case `linestrips`:
						c = new xc(i.data, s);
						break;
					case `triangles`:
					case `polygons`:
					case `polylist`: c = o ? new Es(i.data, s) : new ms(i.data, s);
				}
				n.push(c);
			}
			return n;
		}
		hasNode(e) {
			return this.library.nodes[e] !== void 0;
		}
		getNode(e) {
			return this.getBuild(this.library.nodes[e], this.buildNode.bind(this));
		}
		buildVisualScene(e) {
			let t = new sa();
			t.name = e.name;
			let n = e.children;
			for (let e = 0; e < n.length; e++) {
				let r = n[e];
				t.add(this.getNode(r.id));
			}
			return t;
		}
		hasVisualScene(e) {
			return this.library.visualScenes[e] !== void 0;
		}
		getVisualScene(e) {
			return this.getBuild(this.library.visualScenes[e], this.buildVisualScene.bind(this));
		}
		parseScene(e) {
			let t = o$2(e, `instance_visual_scene`)[0];
			return this.getVisualScene(this.parseId(t.getAttribute(`url`)));
		}
		parseId(e) {
			return e.substring(1);
		}
		setupAnimations() {
			let e = this.library.clips;
			if (this.isEmpty(e) === !0) {
				if (this.isEmpty(this.library.animations) === !1) {
					let e = [];
					for (let t in this.library.animations) {
						let n = this.getAnimation(t);
						for (let t = 0, r = n.length; t < r; t++) e.push(n[t]);
					}
					this.buildDeferredPivotAnimationTracks(e), this.animations.push(new Od(`default`, -1, e));
				}
			} else for (let t in e) this.animations.push(this.getAnimationClip(t));
		}
		buildDeferredPivotAnimationTracks(e) {
			for (let [t, n] of this.deferredPivotAnimations) {
				let r = this.library.nodes[t];
				r && this.buildTransformHierarchyTracks(t, n, r, e);
			}
		}
		buildTransformHierarchyTracks(e, t, n, r) {
			let i = this.transformNodes.get(e);
			if (i === void 0) console.warn(`THREE.ColladaLoader: Transform hierarchy not found for node:`, e);
			else for (let [e, a] of t) {
				let t = i.get(e);
				if (t === void 0) continue;
				let o = n.transforms[e], s = n.transformData[e];
				switch (o) {
					case `translate`:
						this.buildHierarchyTranslateTrack(t, a, s, r);
						break;
					case `rotate`:
						this.buildHierarchyRotateTrack(t, a, s, r);
						break;
					case `scale`: this.buildHierarchyScaleTrack(t, a, s, r);
				}
			}
		}
		buildHierarchyTranslateTrack(e, t, n, r) {
			if (t.default && t.default.stride === 3) {
				let n = t.default, i = new Dd(e.uuid + `.position`, Array.from(n.times), Array.from(n.values)), a = this.getInterpolationInfo(t);
				this.applyInterpolation(i, a, t), r.push(i);
				return;
			}
			let i = this.getTimesForAllAxes(t);
			if (i.length === 0) return;
			let a = [], o = this.getInterpolationInfo(t);
			for (let e = 0; e < i.length; e++) {
				let r = i[e], o = this.getValueAtTime(t.X, r, n.x), s = this.getValueAtTime(t.Y, r, n.y), c = this.getValueAtTime(t.Z, r, n.z);
				a.push(o, s, c);
			}
			let s = new Dd(e.uuid + `.position`, i, a);
			this.applyInterpolation(s, o), r.push(s);
		}
		buildHierarchyRotateTrack(e, t, n, r) {
			let i = t.ANGLE || t.default;
			if (!i) return;
			let a = Array.from(i.times);
			if (a.length === 0) return;
			let o = e.userData.rotationAxis || new R$3(n.axis[0], n.axis[1], n.axis[2]), s = new ci(), c = new ci(), l = [], u = this.getInterpolationInfo(t);
			for (let e = 0; e < a.length; e++) {
				let t = a[e], r = this.getValueAtTime(i, t, n.angle), u = si.degToRad(r);
				s.setFromAxisAngle(o, u), e > 0 && c.dot(s) < 0 && (s.x = -s.x, s.y = -s.y, s.z = -s.z, s.w = -s.w), c.copy(s), l.push(s.x, s.y, s.z, s.w);
			}
			let d = new Td(e.uuid + `.quaternion`, a, l);
			this.applyInterpolation(d, u), r.push(d);
		}
		buildHierarchyScaleTrack(e, t, n, r) {
			if (t.default && t.default.stride === 3) {
				let n = t.default, i = new Dd(e.uuid + `.scale`, Array.from(n.times), Array.from(n.values)), a = this.getInterpolationInfo(t);
				this.applyInterpolation(i, a, t), r.push(i);
				return;
			}
			let i = this.getTimesForAllAxes(t);
			if (i.length === 0) return;
			let a = [], o = this.getInterpolationInfo(t);
			for (let e = 0; e < i.length; e++) {
				let r = i[e], o = this.getValueAtTime(t.X, r, n.x), s = this.getValueAtTime(t.Y, r, n.y), c = this.getValueAtTime(t.Z, r, n.z);
				a.push(o, s, c);
			}
			let s = new Dd(e.uuid + `.scale`, i, a);
			this.applyInterpolation(s, o), r.push(s);
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/ColladaLoader.js
	var c$3 = class extends Fd {
		load(t, r, i, a) {
			let o = this, s = o.path === `` ? bf.extractUrlBase(t) : o.path, c = new Rd(o.manager);
			c.setPriority(o.priority), c.setCache(o.cache), c.setPath(o.path), c.setRequestHeader(o.requestHeader), c.setWithCredentials(o.withCredentials), c.load(t, function(e) {
				try {
					r(o.parse(e, s));
				} catch (e) {
					a ? a(e) : console.error(e), o.manager.itemError(t);
				}
			}, i, a);
		}
		parse(e, t) {
			if (e.length === 0) return { scene: new _a() };
			let n = new d().parse(e);
			if (n === null) return null;
			let { library: c, asset: l, collada: u } = n, d$2 = new Gd(this.manager);
			d$2.setPriority(this.priority), d$2.setCache(this.cache), d$2.setPath(this.resourcePath || t).setCrossOrigin(this.crossOrigin);
			let f;
			n$3 && (f = new n$3(this.manager), f.setPriority(this.priority), f.setCache(this.cache), f.setPath(this.resourcePath || t), f.setRequestHeader(this.requestHeader), f.setWithCredentials(this.withCredentials));
			let { scene: p, animations: m, kinematics: h } = new V$3(c, u, d$2, f).compose();
			return p.animations = m, l.upAxis === `Z_UP` && (console.warn(`THREE.ColladaLoader: You are loading an asset with a Z-UP coordinate system. The loader just rotates the asset to transform it into Y-UP. The vertex data are not converted, see #24289.`), p.rotation.set(-Math.PI / 2, 0, 0)), p.scale.multiplyScalar(l.unit), {
				get animations() {
					return console.warn(`THREE.ColladaLoader: Please access animations over scene.animations now.`), m;
				},
				kinematics: h,
				library: c,
				scene: p
			};
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/curves/NURBSUtils.js
	function n$2(e, t, n) {
		let r = n.length - e - 1;
		if (t >= n[r]) return r - 1;
		if (t <= n[e]) return e;
		let i = e, a = r, o = Math.floor((i + a) / 2);
		for (; t < n[o] || t >= n[o + 1];) t < n[o] ? a = o : i = o, o = Math.floor((i + a) / 2);
		return o;
	}
	function r$2(e, t, n, r) {
		let i = [], a = [], o = [];
		i[0] = 1;
		for (let s = 1; s <= n; ++s) {
			a[s] = t - r[e + 1 - s], o[s] = r[e + s] - t;
			let n = 0;
			for (let e = 0; e < s; ++e) {
				let t = o[e + 1], r = a[s - e], c = i[e] / (t + r);
				i[e] = n + t * c, n = r * c;
			}
			i[s] = n;
		}
		return i;
	}
	function i$3(e, i, a, o) {
		let s = n$2(e, o, i), c = r$2(s, o, e, i), l = new B$5(0, 0, 0, 0);
		for (let t = 0; t <= e; ++t) {
			let n = a[s - e + t], r = c[t], i = n.w * r;
			l.x += n.x * i, l.y += n.y * i, l.z += n.z * i, l.w += n.w * r;
		}
		return l;
	}
	function a$2(e, t, n, r, i) {
		let a = [];
		for (let e = 0; e <= n; ++e) a[e] = 0;
		let o = [];
		for (let e = 0; e <= r; ++e) o[e] = a.slice(0);
		let s = [];
		for (let e = 0; e <= n; ++e) s[e] = a.slice(0);
		s[0][0] = 1;
		let c = a.slice(0), l = a.slice(0);
		for (let r = 1; r <= n; ++r) {
			c[r] = t - i[e + 1 - r], l[r] = i[e + r] - t;
			let n = 0;
			for (let e = 0; e < r; ++e) {
				let t = l[e + 1], i = c[r - e];
				s[r][e] = t + i;
				let a = s[e][r - 1] / s[r][e];
				s[e][r] = n + t * a, n = i * a;
			}
			s[r][r] = n;
		}
		for (let e = 0; e <= n; ++e) o[0][e] = s[e][n];
		for (let e = 0; e <= n; ++e) {
			let t = 0, i = 1, c = [];
			for (let e = 0; e <= n; ++e) c[e] = a.slice(0);
			c[0][0] = 1;
			for (let a = 1; a <= r; ++a) {
				let r = 0, l = e - a, u = n - a;
				e >= a && (c[i][0] = c[t][0] / s[u + 1][l], r = c[i][0] * s[l][u]);
				let d = l >= -1 ? 1 : -l, f = e - 1 <= u ? a - 1 : n - e;
				for (let e = d; e <= f; ++e) c[i][e] = (c[t][e] - c[t][e - 1]) / s[u + 1][l + e], r += c[i][e] * s[l + e][u];
				e <= u && (c[i][a] = -c[t][a - 1] / s[u + 1][e], r += c[i][a] * s[e][u]), o[a][e] = r;
				let p = t;
				t = i, i = p;
			}
		}
		let u = n;
		for (let e = 1; e <= r; ++e) {
			for (let t = 0; t <= n; ++t) o[e][t] *= u;
			u *= n - e;
		}
		return o;
	}
	function o$1(e, r, i, o, s) {
		let c = s < e ? s : e, l = [], u = n$2(e, o, r), d = a$2(u, o, e, c, r), f = [];
		for (let e = 0; e < i.length; ++e) {
			let t = i[e].clone(), n = t.w;
			t.x *= n, t.y *= n, t.z *= n, f[e] = t;
		}
		for (let t = 0; t <= c; ++t) {
			let n = f[u - e].clone().multiplyScalar(d[t][0]);
			for (let r = 1; r <= e; ++r) n.add(f[u - e + r].clone().multiplyScalar(d[t][r]));
			l[t] = n;
		}
		for (let e = c + 1; e <= s; ++e) l[e] = new B$5(0, 0, 0, 0);
		return l;
	}
	function s$2(e, t) {
		let n = 1;
		for (let t = 2; t <= e; ++t) n *= t;
		let r = 1;
		for (let e = 2; e <= t; ++e) r *= e;
		for (let n = 2; n <= e - t; ++n) r *= n;
		return n / r;
	}
	function c$2(t) {
		let n = t.length, r = [], i = [];
		for (let a = 0; a < n; ++a) {
			let n = t[a];
			r[a] = new R$3(n.x, n.y, n.z), i[a] = n.w;
		}
		let a = [];
		for (let e = 0; e < n; ++e) {
			let t = r[e].clone();
			for (let n = 1; n <= e; ++n) t.sub(a[e - n].clone().multiplyScalar(s$2(e, n) * i[n]));
			a[e] = t.divideScalar(i[0]);
		}
		return a;
	}
	function l$1(e, t, n, r, i) {
		return c$2(o$1(e, t, n, r, i));
	}
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/curves/NURBSCurve.js
	var i$2 = class extends il {
		constructor(e, t, r, i, a) {
			super();
			let o = t ? t.length - 1 : 0, s = r ? r.length : 0;
			this.degree = e, this.knots = t, this.controlPoints = [], this.startKnot = i || 0, this.endKnot = a || o;
			for (let e = 0; e < s; ++e) {
				let t = r[e];
				this.controlPoints[e] = new B$5(t.x, t.y, t.z, t.w);
			}
		}
		getPoint(e, n = new R$3()) {
			let i = n, a = this.knots[this.startKnot] + e * (this.knots[this.endKnot] - this.knots[this.startKnot]), o = i$3(this.degree, this.knots, this.controlPoints, a);
			return o.w !== 1 && o.divideScalar(o.w), i.set(o.x, o.y, o.z);
		}
		getTangent(e, n = new R$3()) {
			let i = n, a = this.knots[0] + e * (this.knots[this.knots.length - 1] - this.knots[0]), o = l$1(this.degree, this.knots, this.controlPoints, a, 1);
			return i.copy(o[1]).normalize(), i;
		}
		copy(e) {
			return super.copy(e), this.degree = e.degree, this.knots = [...e.knots], this.controlPoints = e.controlPoints.map((e) => e.clone()), this.startKnot = e.startKnot, this.endKnot = e.endKnot, this;
		}
		toJSON() {
			let e = super.toJSON();
			return e.degree = this.degree, e.knots = [...this.knots], e.controlPoints = this.controlPoints.map((e) => e.toArray()), e.startKnot = this.startKnot, e.endKnot = this.endKnot, e;
		}
		fromJSON(e) {
			return super.fromJSON(e), this.degree = e.degree, this.knots = [...e.knots], this.controlPoints = e.controlPoints.map((e) => new B$5(e[0], e[1], e[2], e[3])), this.startKnot = e.startKnot, this.endKnot = e.endKnot, this;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/FBXLoader.js
	var R$1;
	var z$2;
	var B$3;
	var V$2 = class extends Fd {
		constructor(e) {
			super(e), this.trimAnimationClips = !1;
		}
		load(e, t, n, r) {
			let i = this, a = i.path === `` ? bf.extractUrlBase(e) : i.path, o = new Rd(this.manager);
			o.setPriority(this.priority), o.setCache(this.cache), o.setPath(i.path), o.setResponseType(`arraybuffer`), o.setRequestHeader(i.requestHeader), o.setWithCredentials(i.withCredentials), o.load(e, function(n) {
				try {
					t(i.parse(n, a));
				} catch (t) {
					r ? r(t) : console.error(t), i.manager.itemError(e);
				}
			}, n, r);
		}
		parse(e, t) {
			if (ue(e)) R$1 = new le().parse(e);
			else {
				let t = $$1(e);
				if (!de(t)) throw Error(`THREE.FBXLoader: Unknown format.`);
				if (G$1(t) < 7e3) throw Error(`THREE.FBXLoader: FBX version not supported, FileVersion: ` + G$1(t));
				R$1 = new ce().parse(t);
			}
			let n = new Gd(this.manager).setPath(this.resourcePath || t).setCrossOrigin(this.crossOrigin);
			return n.setPriority(this.priority), n.setCache(this.cache), new H$2(n, this.manager, this.trimAnimationClips).parse(R$1);
		}
	};
	var H$2 = class {
		constructor(e, t, n) {
			this.textureLoader = e, this.manager = t, this.trimAnimationClips = n;
		}
		parse() {
			z$2 = this.parseConnections();
			let e = this.parseImages(), t = this.parseTextures(e), n = this.parseMaterials(t), r = this.parseDeformers(), i = new U$1().parse(r);
			return this.parseScene(r, i, n), B$3;
		}
		parseConnections() {
			let e = /* @__PURE__ */ new Map();
			return `Connections` in R$1 && R$1.Connections.connections.forEach(function(t) {
				let n = t[0], r = t[1], i = t[2];
				e.has(n) || e.set(n, {
					parents: [],
					children: []
				});
				let a = {
					ID: r,
					relationship: i
				};
				e.get(n).parents.push(a), e.has(r) || e.set(r, {
					parents: [],
					children: []
				});
				let o = {
					ID: n,
					relationship: i
				};
				e.get(r).children.push(o);
			}), e;
		}
		parseImages() {
			let e = {}, t = /* @__PURE__ */ new Map();
			if (`Video` in R$1.Objects) {
				let n = R$1.Objects.Video;
				for (let r in n) {
					let i = n[r], a = parseInt(r);
					if (e[a] = i.RelativeFilename || i.Filename, `Content` in i) {
						let e = i.Content instanceof ArrayBuffer && i.Content.byteLength > 0, a = typeof i.Content == `string` && i.Content !== ``;
						if (e || a) {
							let e = this.parseImage(n[r]);
							t.set(i.RelativeFilename || i.Filename, e);
						}
					}
				}
			}
			for (let n in e) {
				let r = e[n];
				e[n] = t.has(r) ? t.get(r) : e[n].split(`\\`).pop();
			}
			return e;
		}
		parseImage(e) {
			let t = e.Content, n = e.RelativeFilename || e.Filename, r = n.slice(n.lastIndexOf(`.`) + 1).toLowerCase(), i;
			switch (r) {
				case `bmp`:
					i = `image/bmp`;
					break;
				case `jpg`:
				case `jpeg`:
					i = `image/jpeg`;
					break;
				case `png`:
					i = `image/png`;
					break;
				case `tif`:
					i = `image/tiff`;
					break;
				case `tga`:
					this.manager.getHandler(`.tga`) === null && console.warn(`FBXLoader: TGA loader not found, skipping `, n), i = `image/tga`;
					break;
				case `webp`:
					i = `image/webp`;
					break;
				default:
					console.warn(`FBXLoader: Image type "` + r + `" is not supported.`);
					return;
			}
			if (typeof t == `string`) return `data:` + i + `;base64,` + t;
			{
				let e = new Uint8Array(t);
				return URL.createObjectURL(new Blob([e], { type: i }));
			}
		}
		parseTextures(e) {
			let t = /* @__PURE__ */ new Map();
			if (`Texture` in R$1.Objects) {
				let n = R$1.Objects.Texture;
				for (let r in n) {
					let i = this.parseTexture(n[r], e);
					t.set(parseInt(r), i);
				}
			}
			return t;
		}
		parseTexture(e, t) {
			let n = this.loadTexture(e, t);
			n.ID = e.id, n.name = e.attrName;
			let r = e.WrapModeU, a = e.WrapModeV, o = r === void 0 ? 0 : r.value, s = a === void 0 ? 0 : a.value;
			if (n.wrapS = o === 0 ? 1e3 : 1001, n.wrapT = s === 0 ? 1e3 : 1001, `Scaling` in e) {
				let t = e.Scaling.value;
				n.repeat.x = t[0], n.repeat.y = t[1];
			}
			if (`Translation` in e) {
				let t = e.Translation.value;
				n.offset.x = t[0], n.offset.y = t[1];
			}
			return n;
		}
		loadTexture(e, t) {
			let n = e.FileName.split(`.`).pop().toLowerCase(), r = this.manager.getHandler(`.${n}`);
			r === null && (r = this.textureLoader);
			let i = r.path;
			i || r.setPath(this.textureLoader.path);
			let a = z$2.get(e.id).children, o;
			if (a !== void 0 && a.length > 0 && t[a[0].ID] !== void 0 && (o = t[a[0].ID], (o.indexOf(`blob:`) === 0 || o.indexOf(`data:`) === 0) && r.setPath(void 0)), o === void 0) return console.warn(`FBXLoader: Undefined filename, creating placeholder texture.`), new z$4();
			let s = r.load(o);
			return r.setPath(i), s;
		}
		parseMaterials(e) {
			let t = /* @__PURE__ */ new Map();
			if (`Material` in R$1.Objects) {
				let n = R$1.Objects.Material;
				for (let r in n) {
					let i = this.parseMaterial(n[r], e);
					i !== null && t.set(parseInt(r), i);
				}
			}
			return t;
		}
		parseMaterial(e, t) {
			let n = e.id, r = e.attrName, i = e.ShadingModel;
			if (typeof i == `object` && (i = i.value), !z$2.has(n)) return null;
			let a = this.parseParameters(e, t, n), o;
			switch (i.toLowerCase()) {
				case `phong`:
					o = new Ju();
					break;
				case `lambert`:
					o = new Zu();
					break;
				default: console.warn(`THREE.FBXLoader: unknown material type "%s". Defaulting to MeshPhongMaterial.`, i), o = new Ju();
			}
			return o.setValues(a), o.name = r, o;
		}
		parseParameters(e, t, n) {
			let r = {};
			e.BumpFactor && (r.bumpScale = e.BumpFactor.value), e.Diffuse ? r.color = gi.colorSpaceToWorking(new U$3().fromArray(e.Diffuse.value), Sn) : e.DiffuseColor && (e.DiffuseColor.type === `Color` || e.DiffuseColor.type === `ColorRGB`) && (r.color = gi.colorSpaceToWorking(new U$3().fromArray(e.DiffuseColor.value), "srgb")), e.DisplacementFactor && (r.displacementScale = e.DisplacementFactor.value), e.Emissive ? r.emissive = gi.colorSpaceToWorking(new U$3().fromArray(e.Emissive.value), Sn) : e.EmissiveColor && (e.EmissiveColor.type === `Color` || e.EmissiveColor.type === `ColorRGB`) && (r.emissive = gi.colorSpaceToWorking(new U$3().fromArray(e.EmissiveColor.value), "srgb")), e.EmissiveFactor && (r.emissiveIntensity = parseFloat(e.EmissiveFactor.value)), r.opacity = 1 - (e.TransparencyFactor ? parseFloat(e.TransparencyFactor.value) : 0), (r.opacity === 1 || r.opacity === 0) && (r.opacity = e.Opacity ? parseFloat(e.Opacity.value) : null, r.opacity === null && (r.opacity = 1)), r.opacity < 1 && (r.transparent = !0), e.ReflectionFactor && (r.reflectivity = e.ReflectionFactor.value), e.Shininess && (r.shininess = e.Shininess.value), e.Specular ? r.specular = gi.colorSpaceToWorking(new U$3().fromArray(e.Specular.value), Sn) : e.SpecularColor && e.SpecularColor.type === `Color` && (r.specular = gi.colorSpaceToWorking(new U$3().fromArray(e.SpecularColor.value), "srgb"));
			let i = this;
			return z$2.get(n).children.forEach(function(e) {
				let n = e.relationship;
				switch (n) {
					case `Bump`:
						r.bumpMap = i.getTexture(t, e.ID);
						break;
					case `Maya|TEX_ao_map`:
						r.aoMap = i.getTexture(t, e.ID);
						break;
					case `DiffuseColor`:
					case `Maya|TEX_color_map`:
						r.map = i.getTexture(t, e.ID), r.map !== void 0 && (r.map.colorSpace = "srgb");
						break;
					case `DisplacementColor`:
						r.displacementMap = i.getTexture(t, e.ID);
						break;
					case `EmissiveColor`:
						r.emissiveMap = i.getTexture(t, e.ID), r.emissiveMap !== void 0 && (r.emissiveMap.colorSpace = "srgb");
						break;
					case `NormalMap`:
					case `Maya|TEX_normal_map`:
						r.normalMap = i.getTexture(t, e.ID);
						break;
					case `ReflectionColor`:
						r.envMap = i.getTexture(t, e.ID), r.envMap !== void 0 && (r.envMap.mapping = 303, r.envMap.colorSpace = "srgb");
						break;
					case `SpecularColor`:
						r.specularMap = i.getTexture(t, e.ID), r.specularMap !== void 0 && (r.specularMap.colorSpace = "srgb");
						break;
					case `TransparentColor`:
					case `TransparencyFactor`:
						r.alphaMap = i.getTexture(t, e.ID), r.transparent = !0;
						break;
					default: console.warn(`THREE.FBXLoader: %s map is not supported in three.js, skipping texture.`, n);
				}
			}), r;
		}
		getTexture(e, t) {
			return `LayeredTexture` in R$1.Objects && t in R$1.Objects.LayeredTexture && (console.warn(`THREE.FBXLoader: layered textures are not supported in three.js. Discarding all but first layer.`), t = z$2.get(t).children[0].ID), e.get(t);
		}
		parseDeformers() {
			let e = {}, t = {};
			if (`Deformer` in R$1.Objects) {
				let n = R$1.Objects.Deformer;
				for (let r in n) {
					let i = n[r], a = z$2.get(parseInt(r));
					if (i.attrType === `Skin`) {
						let t = this.parseSkeleton(a, n);
						t.ID = r, a.parents.length > 1 && console.warn(`THREE.FBXLoader: skeleton attached to more than one geometry is not supported.`), t.geometryID = a.parents[0].ID, e[r] = t;
					} else if (i.attrType === `BlendShape`) {
						let e = { id: r };
						e.rawTargets = this.parseMorphTargets(a, n), e.id = r, a.parents.length > 1 && console.warn(`THREE.FBXLoader: morph target attached to more than one geometry is not supported.`), t[r] = e;
					}
				}
			}
			return {
				skeletons: e,
				morphTargets: t
			};
		}
		parseSkeleton(e, t) {
			let n = [];
			return e.children.forEach(function(e) {
				let r = t[e.ID];
				if (r.attrType !== `Cluster`) return;
				let i = {
					ID: e.ID,
					indices: [],
					weights: [],
					transformLink: new V$5().fromArray(r.TransformLink.a)
				};
				`Indexes` in r && (i.indices = r.Indexes.a, i.weights = r.Weights.a), n.push(i);
			}), {
				rawBones: n,
				bones: []
			};
		}
		parseMorphTargets(e, t) {
			let n = [];
			for (let r = 0; r < e.children.length; r++) {
				let i = e.children[r], a = t[i.ID], o = {
					name: a.attrName,
					initialWeight: a.DeformPercent,
					id: a.id,
					fullWeights: a.FullWeights.a
				};
				if (a.attrType !== `BlendShapeChannel`) return;
				o.geoID = z$2.get(parseInt(i.ID)).children.filter(function(e) {
					return e.relationship === void 0;
				})[0].ID, n.push(o);
			}
			return n;
		}
		parseScene(e, t, n) {
			B$3 = new sa();
			let r = this.parseModels(e.skeletons, t, n), i = R$1.Objects.Model, a = this;
			r.forEach(function(e) {
				let t = i[e.ID];
				a.setLookAtProperties(e, t), z$2.get(e.ID).parents.forEach(function(t) {
					let n = r.get(t.ID);
					n !== void 0 && n.add(e);
				}), e.parent === null && B$3.add(e);
			}), this.addGlobalSceneSettings(), B$3.traverse(function(e) {
				if (e.userData.transformData) {
					e.parent && (e.userData.transformData.parentMatrix = e.parent.matrix, e.userData.transformData.parentMatrixWorld = e.parent.matrixWorld);
					let t = X$1(e.userData.transformData);
					e.applyMatrix4(t), e.updateWorldMatrix();
				}
			});
			let o = this.parsePoseNodes(), s = /* @__PURE__ */ new Set();
			for (let t in e.skeletons) e.skeletons[t].rawBones.forEach(function(n, r) {
				let i = e.skeletons[t].bones[r];
				i && s.add(i.ID);
			});
			let c = new V$5();
			B$3.traverse(function(e) {
				if (e.isBone && e.ID !== void 0 && !s.has(e.ID)) {
					let t = o[e.ID];
					t !== void 0 && (e.parent ? (c.copy(e.parent.matrixWorld).invert(), c.multiply(t)) : c.copy(t), c.decompose(e.position, e.quaternion, e.scale), e.updateMatrix(), e.matrixWorld.copy(t));
				}
			}), this.bindSkeleton(e.skeletons, t, r);
			let l = new se(this.trimAnimationClips).parse();
			B$3.children.length === 1 && B$3.children[0].isGroup && (B$3.children[0].animations = l, Object.assign(B$3.children[0].userData, B$3.userData), B$3 = B$3.children[0]), B$3.animations = l, `GlobalSettings` in R$1 && `UpAxis` in R$1.GlobalSettings && R$1.GlobalSettings.UpAxis.value === 2 && (console.warn(`THREE.FBXLoader: You are loading an asset with a Z-UP coordinate system. The loader just rotates the asset to transform it into Y-UP. The vertex data are not converted.`), B$3.rotation.set(-Math.PI / 2, 0, 0));
		}
		parseModels(e, t, r) {
			let i = /* @__PURE__ */ new Map(), a = R$1.Objects.Model;
			for (let o in a) {
				let s = parseInt(o), c = a[o], l = z$2.get(s), u = this.buildSkeleton(l, e, s, c.attrName);
				if (!u) {
					switch (c.attrType) {
						case `Camera`:
							u = this.createCamera(l);
							break;
						case `Light`:
							u = this.createLight(l);
							break;
						case `Mesh`:
							u = this.createMesh(l, t, r);
							break;
						case `NurbsCurve`:
							u = this.createCurve(l, t);
							break;
						case `LimbNode`:
						case `Root`:
							u = new Ds();
							break;
						default: u = new sa();
					}
					u.name = c.attrName ? Z$3.sanitizeNodeName(c.attrName) : ``, u.userData.originalName = c.attrName, u.ID = s;
				}
				this.getTransformData(u, c), i.set(s, u);
			}
			return i;
		}
		buildSkeleton(e, t, r, i) {
			let a = null;
			return e.parents.forEach(function(e) {
				for (let o in t) {
					let s = t[o];
					s.rawBones.forEach(function(t, o) {
						if (t.ID === e.ID) {
							let e = a;
							a = new Ds(), a.matrixWorld.copy(t.transformLink), a.name = i ? Z$3.sanitizeNodeName(i) : ``, a.userData.originalName = i, a.ID = r, s.bones[o] = a, e !== null && a.add(e);
						}
					});
				}
			}), a;
		}
		createCamera(e) {
			let t, n;
			if (e.children.forEach(function(e) {
				let t = R$1.Objects.NodeAttribute[e.ID];
				t !== void 0 && (n = t);
			}), n === void 0) t = new H$4();
			else {
				let e = 0;
				n.CameraProjectionType !== void 0 && n.CameraProjectionType.value === 1 && (e = 1);
				let r = 1;
				n.NearPlane !== void 0 && (r = n.NearPlane.value / 1e3);
				let i = 1e3;
				n.FarPlane !== void 0 && (i = n.FarPlane.value / 1e3);
				let a = window.innerWidth, o = window.innerHeight;
				n.AspectWidth !== void 0 && n.AspectHeight !== void 0 && (a = n.AspectWidth.value, o = n.AspectHeight.value);
				let s = a / o, c = 45;
				n.FieldOfView !== void 0 && (c = n.FieldOfView.value);
				let l = n.FocalLength ? n.FocalLength.value : null;
				switch (e) {
					case 0:
						t = new of(c, s, r, i), l !== null && t.setFocalLength(l);
						break;
					case 1:
						console.warn(`THREE.FBXLoader: Orthographic cameras not supported yet.`), t = new H$4();
						break;
					default: console.warn(`THREE.FBXLoader: Unknown camera type ` + e + `.`), t = new H$4();
				}
			}
			return t;
		}
		createLight(e) {
			let t, n;
			if (e.children.forEach(function(e) {
				let t = R$1.Objects.NodeAttribute[e.ID];
				t !== void 0 && (n = t);
			}), n === void 0) t = new H$4();
			else {
				let e;
				e = n.LightType === void 0 ? 0 : n.LightType.value;
				let r = 16777215;
				n.Color !== void 0 && (r = gi.colorSpaceToWorking(new U$3().fromArray(n.Color.value), "srgb"));
				let i = n.Intensity === void 0 ? 1 : n.Intensity.value / 100;
				n.CastLightOnObject !== void 0 && n.CastLightOnObject.value === 0 && (i = 0);
				let c = 0;
				switch (n.FarAttenuationEnd !== void 0 && (c = n.EnableFarAttenuation !== void 0 && n.EnableFarAttenuation.value === 0 ? 0 : n.FarAttenuationEnd.value), e) {
					case 0:
						t = new uf(r, i, c, 1);
						break;
					case 1:
						t = new pf(r, i);
						break;
					case 2:
						let e = Math.PI / 3, a = 0;
						n.OuterAngle === void 0 ? n.InnerAngle !== void 0 && (e = si.degToRad(n.InnerAngle.value)) : (e = si.degToRad(n.OuterAngle.value), n.InnerAngle !== void 0 && (a = 1 - n.InnerAngle.value / n.OuterAngle.value, a = Math.max(0, a))), t = new cf(r, i, c, e, a, 1);
						break;
					default: console.warn(`THREE.FBXLoader: Unknown light type ` + n.LightType.value + `, defaulting to a PointLight.`), t = new uf(r, i);
				}
				n.CastShadows !== void 0 && n.CastShadows.value === 1 && (t.castShadow = !0);
			}
			return t;
		}
		createMesh(e, t, n) {
			let r, i = null, a = null, o = [];
			if (e.children.forEach(function(e) {
				t.has(e.ID) && (i = t.get(e.ID)), n.has(e.ID) && o.push(n.get(e.ID));
			}), o.length > 1 ? a = o : o.length > 0 ? a = o[0] : (a = new Ju({
				name: Fd.DEFAULT_MATERIAL_NAME,
				color: 13421772
			}), o.push(a)), `color` in i.attributes && o.forEach(function(e) {
				e.vertexColors = !0;
			}), i.groups.length > 0) {
				let e = !1;
				for (let t = 0, n = i.groups.length; t < n; t++) {
					let n = i.groups[t];
					(n.materialIndex < 0 || n.materialIndex >= o.length) && (n.materialIndex = o.length, e = !0);
				}
				if (e) {
					let e = new Ju();
					o.push(e);
				}
			}
			return i.FBX_Deformer ? (r = new Es(i, a), r.normalizeSkinWeights()) : r = new ms(i, a), r;
		}
		createCurve(e, t) {
			return new xc(e.children.reduce(function(e, n) {
				return t.has(n.ID) && (e = t.get(n.ID)), e;
			}, null), new pc({
				name: Fd.DEFAULT_MATERIAL_NAME,
				color: 3342591,
				linewidth: 1
			}));
		}
		getTransformData(e, t) {
			let n = {};
			`InheritType` in t && (n.inheritType = parseInt(t.InheritType.value)), n.eulerOrder = `RotationOrder` in t ? Z$1(t.RotationOrder.value) : Z$1(0), `Lcl_Translation` in t && (n.translation = t.Lcl_Translation.value), `PreRotation` in t && (n.preRotation = t.PreRotation.value), `Lcl_Rotation` in t && (n.rotation = t.Lcl_Rotation.value), `PostRotation` in t && (n.postRotation = t.PostRotation.value), `Lcl_Scaling` in t && (n.scale = t.Lcl_Scaling.value), `ScalingOffset` in t && (n.scalingOffset = t.ScalingOffset.value), `ScalingPivot` in t && (n.scalingPivot = t.ScalingPivot.value), `RotationOffset` in t && (n.rotationOffset = t.RotationOffset.value), `RotationPivot` in t && (n.rotationPivot = t.RotationPivot.value), e.userData.transformData = n;
		}
		setLookAtProperties(e, t) {
			`LookAtProperty` in t && z$2.get(e.ID).children.forEach(function(t) {
				if (t.relationship === `LookAtProperty`) {
					let n = R$1.Objects.Model[t.ID];
					if (`Lcl_Translation` in n) {
						let t = n.Lcl_Translation.value;
						e.target === void 0 ? e.lookAt(new R$3().fromArray(t)) : (e.target.position.fromArray(t), B$3.add(e.target));
					}
				}
			});
		}
		bindSkeleton(e, t, n) {
			for (let r in e) {
				let i = e[r], a = [];
				for (let e = 0, t = i.bones.length; e < t; e++) {
					let t = new V$5();
					i.bones[e] && i.rawBones[e] && t.copy(i.rawBones[e].transformLink).invert(), a.push(t);
				}
				z$2.get(parseInt(i.ID)).parents.forEach(function(e) {
					if (t.has(e.ID)) {
						let t = e.ID;
						z$2.get(t).parents.forEach(function(e) {
							if (n.has(e.ID)) {
								let t = n.get(e.ID);
								t.updateMatrixWorld(!0), t.bind(new js(i.bones, a), t.matrixWorld);
							}
						});
					}
				});
			}
		}
		parsePoseNodes() {
			let e = {};
			if (`Pose` in R$1.Objects) {
				let t = R$1.Objects.Pose;
				for (let n in t) if (t[n].attrType === `BindPose` && t[n].NbPoseNodes > 0) {
					let r = t[n].PoseNode;
					Array.isArray(r) ? r.forEach(function(t) {
						e[t.Node] = new V$5().fromArray(t.Matrix.a);
					}) : e[r.Node] = new V$5().fromArray(r.Matrix.a);
				}
			}
			return e;
		}
		addGlobalSceneSettings() {
			if (`GlobalSettings` in R$1) {
				if (`AmbientColor` in R$1.GlobalSettings) {
					let t = R$1.GlobalSettings.AmbientColor.value, n = t[0], r = t[1], i = t[2];
					if (n !== 0 || r !== 0 || i !== 0) {
						let t = new U$3().setRGB(n, r, i, Sn);
						B$3.add(new mf(t, 1));
					}
				}
				`UnitScaleFactor` in R$1.GlobalSettings && (B$3.userData.unitScaleFactor = R$1.GlobalSettings.UnitScaleFactor.value);
			}
		}
	};
	var U$1 = class {
		constructor() {
			this.negativeMaterialIndices = !1;
		}
		parse(e) {
			let t = /* @__PURE__ */ new Map();
			if (`Geometry` in R$1.Objects) {
				let n = R$1.Objects.Geometry;
				for (let r in n) {
					let i = z$2.get(parseInt(r)), a = this.parseGeometry(i, n[r], e);
					t.set(parseInt(r), a);
				}
			}
			return this.negativeMaterialIndices === !0 && console.warn(`THREE.FBXLoader: The FBX file contains invalid (negative) material indices. The asset might not render as expected.`), t;
		}
		parseGeometry(e, t, n) {
			switch (t.attrType) {
				case `Mesh`: return this.parseMeshGeometry(e, t, n);
				case `NurbsCurve`: return this.parseNurbsGeometry(t);
			}
		}
		parseMeshGeometry(e, t, n) {
			let r = n.skeletons, i = [], a = e.parents.map(function(e) {
				return R$1.Objects.Model[e.ID];
			});
			if (a.length === 0) return;
			let o = e.children.reduce(function(e, t) {
				return r[t.ID] !== void 0 && (e = r[t.ID]), e;
			}, null);
			e.children.forEach(function(e) {
				n.morphTargets[e.ID] !== void 0 && i.push(n.morphTargets[e.ID]);
			});
			let s = a[0], c = {};
			`RotationOrder` in s && (c.eulerOrder = Z$1(s.RotationOrder.value)), `InheritType` in s && (c.inheritType = parseInt(s.InheritType.value)), `GeometricTranslation` in s && (c.translation = s.GeometricTranslation.value), `GeometricRotation` in s && (c.rotation = s.GeometricRotation.value), `GeometricScaling` in s && (c.scale = s.GeometricScaling.value);
			let l = X$1(c);
			return this.genGeometry(t, o, i, l);
		}
		genGeometry(e, t, n, i) {
			let a = new J$3();
			e.attrName && (a.name = e.attrName);
			let o = this.parseGeoNode(e, t), s = this.genBuffers(o), c = new K$2(s.vertex, 3);
			if (c.applyMatrix4(i), a.setAttribute(`position`, c), s.colors.length > 0 && a.setAttribute(`color`, new K$2(s.colors, 3)), t && (a.setAttribute(`skinIndex`, new eo(s.weightsIndices, 4)), a.setAttribute(`skinWeight`, new K$2(s.vertexWeights, 4)), a.FBX_Deformer = t), s.normal.length > 0) {
				let e = new di().getNormalMatrix(i), t = new K$2(s.normal, 3);
				t.applyNormalMatrix(e), a.setAttribute(`normal`, t);
			}
			if (s.uvs.forEach(function(e, t) {
				let n = t === 0 ? `uv` : `uv${t}`;
				a.setAttribute(n, new K$2(s.uvs[t], 2));
			}), o.material && o.material.mappingType !== `AllSame`) {
				let e = s.materialIndex[0], t = 0;
				if (s.materialIndex.forEach(function(n, r) {
					n !== e && (a.addGroup(t, r - t, e), e = n, t = r);
				}), a.groups.length > 0) {
					let t = a.groups[a.groups.length - 1], n = t.start + t.count;
					n !== s.materialIndex.length && a.addGroup(n, s.materialIndex.length - n, e);
				}
				a.groups.length === 0 && a.addGroup(0, s.materialIndex.length, s.materialIndex[0]);
			}
			return this.addMorphTargets(a, e, n, i), a;
		}
		parseGeoNode(e, t) {
			let n = {};
			if (n.vertexPositions = e.Vertices === void 0 ? [] : e.Vertices.a, n.vertexIndices = e.PolygonVertexIndex === void 0 ? [] : e.PolygonVertexIndex.a, e.LayerElementColor && e.LayerElementColor[0].Colors && (n.color = this.parseVertexColors(e.LayerElementColor[0])), e.LayerElementMaterial && (n.material = this.parseMaterialIndices(e.LayerElementMaterial[0])), e.LayerElementNormal && (n.normal = this.parseNormals(e.LayerElementNormal[0])), e.LayerElementUV) {
				n.uv = [];
				let t = 0;
				for (; e.LayerElementUV[t];) e.LayerElementUV[t].UV && n.uv.push(this.parseUVs(e.LayerElementUV[t])), t++;
			}
			return n.weightTable = {}, t !== null && (n.skeleton = t, t.rawBones.forEach(function(e, t) {
				e.indices.forEach(function(r, i) {
					n.weightTable[r] === void 0 && (n.weightTable[r] = []), n.weightTable[r].push({
						id: t,
						weight: e.weights[i]
					});
				});
			})), n;
		}
		genBuffers(e) {
			let t = {
				vertex: [],
				normal: [],
				colors: [],
				uvs: [],
				materialIndex: [],
				vertexWeights: [],
				weightsIndices: []
			}, n = 0, r = 0, i = !1, a = [], o = [], s = [], c = [], l = [], u = [], d = this;
			return e.vertexIndices.forEach(function(f, p) {
				let m, h = !1;
				f < 0 && (f ^= -1, h = !0);
				let g = [], _ = [];
				if (a.push(f * 3, f * 3 + 1, f * 3 + 2), e.color) {
					let t = q$1(p, n, f, e.color);
					s.push(t[0], t[1], t[2]);
				}
				if (e.skeleton) {
					if (e.weightTable[f] !== void 0 && e.weightTable[f].forEach(function(e) {
						_.push(e.weight), g.push(e.id);
					}), _.length > 4) {
						i ||= (console.warn(`THREE.FBXLoader: Vertex has more than 4 skinning weights assigned to vertex. Deleting additional weights.`), !0);
						let e = [
							0,
							0,
							0,
							0
						], t = [
							0,
							0,
							0,
							0
						];
						_.forEach(function(n, r) {
							let i = n, a = g[r];
							t.forEach(function(t, n, r) {
								if (i > t) {
									r[n] = i, i = t;
									let o = e[n];
									e[n] = a, a = o;
								}
							});
						}), g = e, _ = t;
					}
					for (; _.length < 4;) _.push(0), g.push(0);
					for (let e = 0; e < 4; ++e) l.push(_[e]), u.push(g[e]);
				}
				if (e.normal) {
					let t = q$1(p, n, f, e.normal);
					o.push(t[0], t[1], t[2]);
				}
				e.material && e.material.mappingType !== `AllSame` && (m = q$1(p, n, f, e.material)[0], m < 0 && (d.negativeMaterialIndices = !0, m = 0)), e.uv && e.uv.forEach(function(e, t) {
					let r = q$1(p, n, f, e);
					c[t] === void 0 && (c[t] = []), c[t].push(r[0]), c[t].push(r[1]);
				}), r++, h && (d.genFace(t, e, a, m, o, s, c, l, u, r), n++, r = 0, a = [], o = [], s = [], c = [], l = [], u = []);
			}), t;
		}
		getNormalNewell(e) {
			let t = new R$3(0, 0, 0);
			for (let n = 0; n < e.length; n++) {
				let r = e[n], i = e[(n + 1) % e.length];
				t.x += (r.y - i.y) * (r.z + i.z), t.y += (r.z - i.z) * (r.x + i.x), t.z += (r.x - i.x) * (r.y + i.y);
			}
			return t.normalize(), t;
		}
		getNormalTangentAndBitangent(e) {
			let t = this.getNormalNewell(e), n = (Math.abs(t.z) > .5 ? new R$3(0, 1, 0) : new R$3(0, 0, 1)).cross(t).normalize();
			return {
				normal: t,
				tangent: n,
				bitangent: t.clone().cross(n).normalize()
			};
		}
		flattenVertex(e, t, n) {
			return new L$2(e.dot(t), e.dot(n));
		}
		genFace(e, t, n, r, i, a, o, s, c, l) {
			let u;
			if (l > 3) {
				let e = [], r = t.baseVertexPositions || t.vertexPositions;
				for (let t = 0; t < n.length; t += 3) e.push(new R$3(r[n[t]], r[n[t + 1]], r[n[t + 2]]));
				let { tangent: i, bitangent: a } = this.getNormalTangentAndBitangent(e), o = [];
				for (let t of e) o.push(this.flattenVertex(t, i, a));
				u = mu.triangulateShape(o, []);
			} else u = [[
				0,
				1,
				2
			]];
			for (let [l, d, f] of u) e.vertex.push(t.vertexPositions[n[l * 3]]), e.vertex.push(t.vertexPositions[n[l * 3 + 1]]), e.vertex.push(t.vertexPositions[n[l * 3 + 2]]), e.vertex.push(t.vertexPositions[n[d * 3]]), e.vertex.push(t.vertexPositions[n[d * 3 + 1]]), e.vertex.push(t.vertexPositions[n[d * 3 + 2]]), e.vertex.push(t.vertexPositions[n[f * 3]]), e.vertex.push(t.vertexPositions[n[f * 3 + 1]]), e.vertex.push(t.vertexPositions[n[f * 3 + 2]]), t.skeleton && (e.vertexWeights.push(s[l * 4]), e.vertexWeights.push(s[l * 4 + 1]), e.vertexWeights.push(s[l * 4 + 2]), e.vertexWeights.push(s[l * 4 + 3]), e.vertexWeights.push(s[d * 4]), e.vertexWeights.push(s[d * 4 + 1]), e.vertexWeights.push(s[d * 4 + 2]), e.vertexWeights.push(s[d * 4 + 3]), e.vertexWeights.push(s[f * 4]), e.vertexWeights.push(s[f * 4 + 1]), e.vertexWeights.push(s[f * 4 + 2]), e.vertexWeights.push(s[f * 4 + 3]), e.weightsIndices.push(c[l * 4]), e.weightsIndices.push(c[l * 4 + 1]), e.weightsIndices.push(c[l * 4 + 2]), e.weightsIndices.push(c[l * 4 + 3]), e.weightsIndices.push(c[d * 4]), e.weightsIndices.push(c[d * 4 + 1]), e.weightsIndices.push(c[d * 4 + 2]), e.weightsIndices.push(c[d * 4 + 3]), e.weightsIndices.push(c[f * 4]), e.weightsIndices.push(c[f * 4 + 1]), e.weightsIndices.push(c[f * 4 + 2]), e.weightsIndices.push(c[f * 4 + 3])), t.color && (e.colors.push(a[l * 3]), e.colors.push(a[l * 3 + 1]), e.colors.push(a[l * 3 + 2]), e.colors.push(a[d * 3]), e.colors.push(a[d * 3 + 1]), e.colors.push(a[d * 3 + 2]), e.colors.push(a[f * 3]), e.colors.push(a[f * 3 + 1]), e.colors.push(a[f * 3 + 2])), t.material && t.material.mappingType !== `AllSame` && (e.materialIndex.push(r), e.materialIndex.push(r), e.materialIndex.push(r)), t.normal && (e.normal.push(i[l * 3]), e.normal.push(i[l * 3 + 1]), e.normal.push(i[l * 3 + 2]), e.normal.push(i[d * 3]), e.normal.push(i[d * 3 + 1]), e.normal.push(i[d * 3 + 2]), e.normal.push(i[f * 3]), e.normal.push(i[f * 3 + 1]), e.normal.push(i[f * 3 + 2])), t.uv && t.uv.forEach(function(t, n) {
				e.uvs[n] === void 0 && (e.uvs[n] = []), e.uvs[n].push(o[n][l * 2]), e.uvs[n].push(o[n][l * 2 + 1]), e.uvs[n].push(o[n][d * 2]), e.uvs[n].push(o[n][d * 2 + 1]), e.uvs[n].push(o[n][f * 2]), e.uvs[n].push(o[n][f * 2 + 1]);
			});
		}
		addMorphTargets(e, t, n, r) {
			if (n.length === 0) return;
			e.morphTargetsRelative = !0, e.morphAttributes.position = [];
			let i = r.clone().setPosition(0, 0, 0), a = this;
			n.forEach(function(n) {
				n.rawTargets.forEach(function(n) {
					let r = R$1.Objects.Geometry[n.geoID];
					r !== void 0 && a.genMorphGeometry(e, t, r, i, n.name);
				});
			});
		}
		genMorphGeometry(e, t, n, r, i) {
			let a = t.Vertices === void 0 ? [] : t.Vertices.a, o = t.PolygonVertexIndex === void 0 ? [] : t.PolygonVertexIndex.a, s = n.Vertices === void 0 ? [] : n.Vertices.a, c = n.Indexes === void 0 ? [] : n.Indexes.a, l = e.attributes.position.count * 3, u = new Float32Array(l);
			for (let e = 0; e < c.length; e++) {
				let t = c[e] * 3;
				u[t] = s[e * 3], u[t + 1] = s[e * 3 + 1], u[t + 2] = s[e * 3 + 2];
			}
			let f = {
				vertexIndices: o,
				vertexPositions: u,
				baseVertexPositions: a
			}, m = new K$2(this.genBuffers(f).vertex, 3);
			m.name = i || n.attrName, m.applyMatrix4(r), e.morphAttributes.position.push(m);
		}
		parseNormals(e) {
			let t = e.MappingInformationType, n = e.ReferenceInformationType, r = e.Normals.a, i = [];
			return n === `IndexToDirect` && (`NormalIndex` in e ? i = e.NormalIndex.a : `NormalsIndex` in e && (i = e.NormalsIndex.a)), {
				dataSize: 3,
				buffer: r,
				indices: i,
				mappingType: t,
				referenceType: n
			};
		}
		parseUVs(e) {
			let t = e.MappingInformationType, n = e.ReferenceInformationType, r = e.UV.a, i = [];
			return n === `IndexToDirect` && (i = e.UVIndex.a), {
				dataSize: 2,
				buffer: r,
				indices: i,
				mappingType: t,
				referenceType: n
			};
		}
		parseVertexColors(e) {
			let t = e.MappingInformationType, n = e.ReferenceInformationType, r = e.Colors.a, i = [];
			n === `IndexToDirect` && (i = e.ColorIndex.a);
			for (let e = 0, t = new U$3(); e < r.length; e += 4) t.fromArray(r, e), gi.colorSpaceToWorking(t, Sn), t.toArray(r, e);
			return {
				dataSize: 4,
				buffer: r,
				indices: i,
				mappingType: t,
				referenceType: n
			};
		}
		parseMaterialIndices(e) {
			let t = e.MappingInformationType, n = e.ReferenceInformationType;
			if (t === `NoMappingInformation`) return {
				dataSize: 1,
				buffer: [0],
				indices: [0],
				mappingType: `AllSame`,
				referenceType: n
			};
			let r = e.Materials.a, i = [];
			for (let e = 0; e < r.length; ++e) i.push(e);
			return {
				dataSize: 1,
				buffer: r,
				indices: i,
				mappingType: t,
				referenceType: n
			};
		}
		parseNurbsGeometry(e) {
			let t = parseInt(e.Order);
			if (isNaN(t)) return console.error(`THREE.FBXLoader: Invalid Order %s given for geometry ID: %s`, e.Order, e.id), new J$3();
			let n = t - 1, i = e.KnotVector.a, a = [], o = e.Points.a;
			for (let e = 0, t = o.length; e < t; e += 4) a.push(new B$5().fromArray(o, e));
			let s, c;
			if (e.Form === `Closed`) a.push(a[0]);
			else if (e.Form === `Periodic`) {
				s = n, c = i.length - 1 - s;
				for (let e = 0; e < n; ++e) a.push(a[e]);
			}
			let l = new i$2(n, i, a, s, c).getPoints(a.length * 12);
			return new J$3().setFromPoints(l);
		}
	};
	var se = class {
		constructor(e) {
			this.trimAnimationClips = e;
		}
		parse() {
			let e = [], t = this.parseClips();
			if (t !== void 0) for (let n in t) {
				let r = t[n], i = this.addClip(r);
				e.push(i);
			}
			return e;
		}
		parseClips() {
			if (R$1.Objects.AnimationCurve === void 0) return;
			let e = this.parseAnimationCurveNodes();
			this.parseAnimationCurves(e);
			let t = this.parseAnimationLayers(e);
			return this.parseAnimStacks(t);
		}
		parseAnimationCurveNodes() {
			let e = R$1.Objects.AnimationCurveNode, t = /* @__PURE__ */ new Map();
			for (let n in e) {
				let r = e[n];
				if (r.attrName.match(/S|R|T|DeformPercent/) !== null) {
					let e = {
						id: r.id,
						attr: r.attrName,
						curves: {}
					};
					t.set(e.id, e);
				}
			}
			return t;
		}
		parseAnimationCurves(e) {
			let t = R$1.Objects.AnimationCurve;
			for (let n in t) {
				let r = {
					id: t[n].id,
					times: t[n].KeyTime.a.map(K$1),
					values: t[n].KeyValueFloat.a
				}, i = z$2.get(r.id);
				if (i !== void 0) {
					let t = i.parents[0].ID, n = i.parents[0].relationship;
					if (!e.has(t)) continue;
					n.match(/X/) ? e.get(t).curves.x = r : n.match(/Y/) ? e.get(t).curves.y = r : n.match(/Z/) ? e.get(t).curves.z = r : n.match(/DeformPercent/) && (e.get(t).curves.morph = r);
				}
			}
		}
		parseAnimationLayers(e) {
			let t = R$1.Objects.AnimationLayer, n = /* @__PURE__ */ new Map();
			for (let r in t) {
				let t = [], i = z$2.get(parseInt(r));
				i !== void 0 && (i.children.forEach(function(n, r) {
					if (e.has(n.ID)) {
						let i = e.get(n.ID);
						if (i.curves.x !== void 0 || i.curves.y !== void 0 || i.curves.z !== void 0) {
							if (t[r] === void 0) {
								let e = z$2.get(n.ID).parents.filter(function(e) {
									return e.relationship !== void 0;
								});
								if (e.length === 0) return;
								let i = e[0].ID;
								if (i !== void 0) {
									let e = R$1.Objects.Model[i.toString()];
									if (e === void 0) {
										console.warn(`THREE.FBXLoader: Encountered a unused curve.`, n);
										return;
									}
									let a = {
										modelName: e.attrName ? Z$3.sanitizeNodeName(e.attrName) : ``,
										ID: e.id,
										initialPosition: [
											0,
											0,
											0
										],
										initialRotation: [
											0,
											0,
											0
										],
										initialScale: [
											1,
											1,
											1
										]
									};
									B$3.traverse(function(t) {
										t.ID === e.id && (a.transform = t.matrix, t.userData.transformData && (a.eulerOrder = t.userData.transformData.eulerOrder, t.userData.transformData.rotation && (a.initialRotation = t.userData.transformData.rotation)));
									}), a.transform ||= new V$5(), `PreRotation` in e && (a.preRotation = e.PreRotation.value), `PostRotation` in e && (a.postRotation = e.PostRotation.value), t[r] = a;
								}
							}
							t[r] && (t[r][i.attr] = i);
						} else if (i.curves.morph !== void 0) {
							if (t[r] === void 0) {
								let e = z$2.get(n.ID).parents.filter(function(e) {
									return e.relationship !== void 0;
								});
								if (e.length === 0) return;
								let i = e[0].ID, a = z$2.get(i).parents[0].ID, o = z$2.get(a).parents[0].ID, s = z$2.get(o).parents[0].ID, c = R$1.Objects.Model[s], l = {
									modelName: c.attrName ? Z$3.sanitizeNodeName(c.attrName) : ``,
									morphName: R$1.Objects.Deformer[i].attrName
								};
								t[r] = l;
							}
							t[r][i.attr] = i;
						}
					}
				}), n.set(parseInt(r), t));
			}
			return n;
		}
		parseAnimStacks(e) {
			let t = R$1.Objects.AnimationStack, n = {};
			for (let r in t) {
				let i = z$2.get(parseInt(r)).children;
				i.length > 1 && console.warn(`THREE.FBXLoader: Encountered an animation stack with multiple layers, this is currently not supported. Ignoring subsequent layers.`);
				let a = e.get(i[0].ID), o = t[r];
				n[r] = {
					name: o.attrName,
					layer: a,
					localStart: o.LocalStart === void 0 ? 0 : K$1(Number(o.LocalStart.value)),
					localStop: o.LocalStop === void 0 ? 0 : K$1(Number(o.LocalStop.value))
				};
			}
			return n;
		}
		addClip(e) {
			let n = [], r = this;
			return e.layer.forEach(function(e) {
				n = n.concat(r.generateTracks(e));
			}), this.trimAnimationClips === !0 && e.localStop > e.localStart && (n = this.trimTracks(n, e.localStart, e.localStop)), new Od(e.name, -1, n);
		}
		trimTracks(e, t, n) {
			let r = Math.fround(t), i = Math.fround(n), a = [];
			for (let t = 0; t < e.length; t++) {
				let n = e[t], o = n.getValueSize(), s = [], c = [];
				for (let e = 0; e < n.times.length; e++) {
					let t = n.times[e];
					if (!(t < r || t > i)) {
						s.push(t - r);
						for (let t = 0; t < o; t++) c.push(n.values[e * o + t]);
					}
				}
				s.length !== 0 && (n.times = new Float32Array(s), n.values = new Float32Array(c), a.push(n));
			}
			return a;
		}
		generateTracks(e) {
			let t = [], n = new R$3(), r = new R$3();
			if (e.transform && e.transform.decompose(n, new ci(), r), n = n.toArray(), r = r.toArray(), e.T !== void 0 && Object.keys(e.T.curves).length > 0) {
				let r = this.generateVectorTrack(e.modelName, e.T.curves, n, `position`);
				r !== void 0 && t.push(r);
			}
			if (e.R !== void 0 && Object.keys(e.R.curves).length > 0) {
				let n = this.generateRotationTrack(e.modelName, e.R.curves, e.preRotation, e.postRotation, e.eulerOrder, e.initialRotation);
				n !== void 0 && t.push(n);
			}
			if (e.S !== void 0 && Object.keys(e.S.curves).length > 0) {
				let n = this.generateVectorTrack(e.modelName, e.S.curves, r, `scale`);
				n !== void 0 && t.push(n);
			}
			if (e.DeformPercent !== void 0) {
				let n = this.generateMorphTrack(e);
				n !== void 0 && t.push(n);
			}
			return t;
		}
		generateVectorTrack(e, t, n, r) {
			let i = this.getTimesForAllAxes(t), a = this.getKeyframeTrackValues(i, t, n);
			return new Dd(e + `.` + r, i, a);
		}
		generateRotationTrack(e, t, n, r, i, a) {
			let o, s;
			if (t.x !== void 0 || t.y !== void 0 || t.z !== void 0) {
				let e = this.getTimesForAllAxes(t);
				if (e.length > 0) {
					let n = a || [
						0,
						0,
						0
					], r = this.synchronizeCurve(t.x, e, n[0]), c = this.synchronizeCurve(t.y, e, n[1]), l = this.synchronizeCurve(t.z, e, n[2]), u = this.interpolateRotations(r, c, l, i);
					o = u[0], s = u[1];
				}
			}
			let c = Z$1(0);
			n !== void 0 && (n = n.map(si.degToRad), n.push(c), n = new Hi().fromArray(n), n = new ci().setFromEuler(n)), r !== void 0 && (r = r.map(si.degToRad), r.push(c), r = new Hi().fromArray(r), r = new ci().setFromEuler(r).invert());
			let u = new ci(), d = new Hi(), f = [];
			if (s && o) {
				for (let e = 0; e < s.length; e += 3) d.set(s[e], s[e + 1], s[e + 2], i), u.setFromEuler(d), n !== void 0 && u.premultiply(n), r !== void 0 && u.multiply(r), e > 2 && new ci().fromArray(f, (e - 3) / 3 * 4).dot(u) < 0 && u.set(-u.x, -u.y, -u.z, -u.w), u.toArray(f, e / 3 * 4);
				return new Td(e + `.quaternion`, o, f);
			}
		}
		generateMorphTrack(e) {
			let t = e.DeformPercent.curves.morph, n = t.values.map(function(e) {
				return e / 100;
			}), r = B$3.getObjectByName(e.modelName).morphTargetDictionary[e.morphName];
			return new Cd(e.modelName + `.morphTargetInfluences[` + r + `]`, t.times, n);
		}
		getTimesForAllAxes(e) {
			let t = [];
			if (e.x !== void 0 && (t = t.concat(e.x.times)), e.y !== void 0 && (t = t.concat(e.y.times)), e.z !== void 0 && (t = t.concat(e.z.times)), t = t.sort(function(e, t) {
				return e - t;
			}), t.length > 1) {
				let e = 1, n = t[0];
				for (let r = 1; r < t.length; r++) {
					let i = t[r];
					i !== n && (t[e] = i, n = i, e++);
				}
				t = t.slice(0, e);
			}
			return t;
		}
		getKeyframeTrackValues(e, t, n) {
			let r = n, i = [], a = -1, o = -1, s = -1;
			return e.forEach(function(e) {
				if (t.x && (a = t.x.times.indexOf(e)), t.y && (o = t.y.times.indexOf(e)), t.z && (s = t.z.times.indexOf(e)), a !== -1) {
					let e = t.x.values[a];
					i.push(e), r[0] = e;
				} else i.push(r[0]);
				if (o !== -1) {
					let e = t.y.values[o];
					i.push(e), r[1] = e;
				} else i.push(r[1]);
				if (s !== -1) {
					let e = t.z.values[s];
					i.push(e), r[2] = e;
				} else i.push(r[2]);
			}), i;
		}
		synchronizeCurve(e, t, n) {
			if (e === void 0) return {
				times: t,
				values: t.map(() => n)
			};
			if (e.times.length === t.length) return e;
			let r = [];
			for (let i = 0; i < t.length; i++) r.push(this.sampleCurveValue(e, t[i], n));
			return {
				times: t,
				values: r
			};
		}
		sampleCurveValue(e, t, n) {
			let r = e.times, i = e.values;
			if (t <= r[0]) return i[0];
			if (t >= r[r.length - 1]) return i[i.length - 1];
			for (let e = 0; e < r.length - 1; e++) if (t >= r[e] && t <= r[e + 1]) {
				if (r[e] === t) return i[e];
				let n = (t - r[e]) / (r[e + 1] - r[e]);
				return i[e] * (1 - n) + i[e + 1] * n;
			}
			return n;
		}
		interpolateRotations(e, t, n, r) {
			let i = [], a = [];
			i.push(e.times[0]), a.push(si.degToRad(e.values[0])), a.push(si.degToRad(t.values[0])), a.push(si.degToRad(n.values[0]));
			for (let o = 1; o < e.values.length; o++) {
				let s = [
					e.values[o - 1],
					t.values[o - 1],
					n.values[o - 1]
				];
				if (isNaN(s[0]) || isNaN(s[1]) || isNaN(s[2])) continue;
				let c = s.map(si.degToRad), u = [
					e.values[o],
					t.values[o],
					n.values[o]
				];
				if (isNaN(u[0]) || isNaN(u[1]) || isNaN(u[2])) continue;
				let d = u.map(si.degToRad), f = [
					u[0] - s[0],
					u[1] - s[1],
					u[2] - s[2]
				], p = [
					Math.abs(f[0]),
					Math.abs(f[1]),
					Math.abs(f[2])
				];
				if (p[0] >= 180 || p[1] >= 180 || p[2] >= 180) {
					let t = Math.max(...p) / 180, n = new Hi(...c, r), s = new Hi(...d, r), u = new ci().setFromEuler(n), f = new ci().setFromEuler(s);
					u.dot(f) < 0 && f.set(-f.x, -f.y, -f.z, -f.w);
					let m = e.times[o - 1], h = e.times[o] - m, g = new ci(), _ = new Hi();
					for (let e = 0; e < 1; e += 1 / t) g.copy(u.clone().slerp(f.clone(), e)), i.push(m + e * h), _.setFromQuaternion(g, r), a.push(_.x), a.push(_.y), a.push(_.z);
				} else i.push(e.times[o]), a.push(si.degToRad(e.values[o])), a.push(si.degToRad(t.values[o])), a.push(si.degToRad(n.values[o]));
			}
			return [i, a];
		}
	};
	var ce = class {
		getPrevNode() {
			return this.nodeStack[this.currentIndent - 2];
		}
		getCurrentNode() {
			return this.nodeStack[this.currentIndent - 1];
		}
		getCurrentProp() {
			return this.currentProp;
		}
		pushStack(e) {
			this.nodeStack.push(e), this.currentIndent += 1;
		}
		popStack() {
			this.nodeStack.pop(), --this.currentIndent;
		}
		setCurrentProp(e, t) {
			this.currentProp = e, this.currentPropName = t;
		}
		parse(e) {
			this.currentIndent = 0, this.allNodes = Object.create(null), this.nodeStack = [], this.currentProp = [], this.currentPropName = ``;
			let t = this, n = e.split(/[\r\n]+/);
			return n.forEach(function(e, r) {
				let i = e.match(/^[\s\t]*;/), a = e.match(/^[\s\t]*$/);
				if (i || a) return;
				let o = e.match(`^\\t{` + t.currentIndent + `}(\\w+):(.*){`, ``), s = e.match(`^\\t{` + t.currentIndent + `}(\\w+):[\\s\\t\\r\\n](.*)`), c = e.match(`^\\t{` + (t.currentIndent - 1) + `}}`);
				o ? t.parseNodeBegin(e, o) : s ? t.parseNodeProperty(e, s, n[++r]) : c ? t.popStack() : e.match(/^[^\s\t}]/) && t.parseNodePropertyContinued(e);
			}), this.allNodes;
		}
		parseNodeBegin(e, t) {
			let n = t[1].trim().replace(/^"/, ``).replace(/"$/, ``), r = t[2].split(`,`).map(function(e) {
				return e.trim().replace(/^"/, ``).replace(/"$/, ``);
			}), i = Object.create(null);
			i.name = n;
			let a = this.parseNodeAttr(r), o = this.getCurrentNode();
			this.currentIndent === 0 ? this.allNodes[n] = i : n in o ? (n === `PoseNode` ? o.PoseNode.push(i) : o[n].id !== void 0 && (o[n] = Object.create(null), o[n][o[n].id] = o[n]), a.id !== `` && (o[n][a.id] = i)) : typeof a.id == `number` ? (o[n] = Object.create(null), o[n][a.id] = i) : n !== `Properties70` && (o[n] = n === `PoseNode` ? [i] : i), typeof a.id == `number` && (i.id = a.id), a.name !== `` && (i.attrName = a.name), a.type !== `` && (i.attrType = a.type), this.pushStack(i);
		}
		parseNodeAttr(e) {
			let t = e[0];
			e[0] !== `` && (t = parseInt(e[0]), isNaN(t) && (t = e[0]));
			let n = ``, r = ``;
			return e.length > 1 && (n = e[1].replace(/^(\w+)::/, ``), r = e[2]), {
				id: t,
				name: n,
				type: r
			};
		}
		parseNodeProperty(e, t, n) {
			let r = t[1].replace(/^"/, ``).replace(/"$/, ``).trim(), i = t[2].replace(/^"/, ``).replace(/"$/, ``).trim();
			r === `Content` && i === `,` && (i = n.replace(/"/g, ``).replace(/,$/, ``).trim());
			let a = this.getCurrentNode();
			if (a.name === `Properties70`) this.parseNodeSpecialProperty(e, r, i);
			else {
				if (r === `C`) {
					let e = i.split(`,`).slice(1), t = parseInt(e[0]), n = parseInt(e[1]), o = i.split(`,`).slice(3);
					o = o.map(function(e) {
						return e.trim().replace(/^"/, ``);
					}), r = `connections`, i = [t, n], pe(i, o), a[r] === void 0 && (a[r] = []);
				}
				r === `Node` && (a.id = i), r in a && Array.isArray(a[r]) ? a[r].push(i) : r === `a` ? a.a = i : a[r] = i, this.setCurrentProp(a, r), r === `a` && i.slice(-1) !== `,` && (a.a = Q$1(i));
			}
		}
		parseNodePropertyContinued(e) {
			let t = this.getCurrentNode();
			t.a += e, e.slice(-1) !== `,` && (t.a = Q$1(t.a));
		}
		parseNodeSpecialProperty(e, t, n) {
			let r = n.split(`",`).map(function(e) {
				return e.trim().replace(/^\"/, ``).replace(/\s/, `_`);
			}), i = r[0], a = r[1], o = r[2], s = r[3], c = r[4];
			switch (a) {
				case `int`:
				case `enum`:
				case `bool`:
				case `ULongLong`:
				case `double`:
				case `Number`:
				case `FieldOfView`:
					c = parseFloat(c);
					break;
				case `Color`:
				case `ColorRGB`:
				case `Vector3D`:
				case `Lcl_Translation`:
				case `Lcl_Rotation`:
				case `Lcl_Scaling`: c = Q$1(c);
			}
			this.getPrevNode()[i] = {
				type: a,
				type2: o,
				flag: s,
				value: c
			}, this.setCurrentProp(this.getPrevNode(), i);
		}
	};
	var le = class {
		parse(e) {
			let t = new W$1(e);
			t.skip(23);
			let n = t.getUint32();
			if (n < 6400) throw Error(`THREE.FBXLoader: FBX version not supported, FileVersion: ` + n);
			let r = Object.create(null);
			for (; !this.endOfContent(t);) {
				let e = this.parseNode(t, n);
				e !== null && (r[e.name] = e);
			}
			return r;
		}
		endOfContent(e) {
			return e.size() % 16 == 0 ? (e.getOffset() + 160 + 16 & -16) >= e.size() : e.getOffset() + 160 + 16 >= e.size();
		}
		parseNode(e, t) {
			let n = Object.create(null), r = t >= 7500 ? e.getUint64() : e.getUint32(), i = t >= 7500 ? e.getUint64() : e.getUint32();
			t >= 7500 ? e.getUint64() : e.getUint32();
			let a = e.getUint8(), o = e.getString(a);
			if (r === 0) return null;
			let s = [];
			for (let t = 0; t < i; t++) s.push(this.parseProperty(e));
			let c = s.length > 0 ? s[0] : ``, l = s.length > 1 ? s[1] : ``, u = s.length > 2 ? s[2] : ``;
			for (n.singleProperty = i === 1 && e.getOffset() === r; r > e.getOffset();) {
				let r = this.parseNode(e, t);
				r !== null && this.parseSubNode(o, n, r);
			}
			return n.propertyList = s, typeof c == `number` && (n.id = c), l !== `` && (n.attrName = l), u !== `` && (n.attrType = u), o !== `` && (n.name = o), n;
		}
		parseSubNode(e, t, n) {
			if (n.singleProperty === !0) {
				let e = n.propertyList[0];
				Array.isArray(e) ? (t[n.name] = n, n.a = e) : t[n.name] = e;
			} else if (e === `Connections` && n.name === `C`) {
				let e = [];
				n.propertyList.forEach(function(t, n) {
					n !== 0 && e.push(t);
				}), t.connections === void 0 && (t.connections = []), t.connections.push(e);
			} else if (n.name === `Properties70`) Object.keys(n).forEach(function(e) {
				t[e] = n[e];
			});
			else if (e === `Properties70` && n.name === `P`) {
				let e = n.propertyList[0], r = n.propertyList[1], i = n.propertyList[2], a = n.propertyList[3], o;
				e.indexOf(`Lcl `) === 0 && (e = e.replace(`Lcl `, `Lcl_`)), r.indexOf(`Lcl `) === 0 && (r = r.replace(`Lcl `, `Lcl_`)), o = r === `Color` || r === `ColorRGB` || r === `Vector` || r === `Vector3D` || r.indexOf(`Lcl_`) === 0 ? [
					n.propertyList[4],
					n.propertyList[5],
					n.propertyList[6]
				] : n.propertyList[4], t[e] = {
					type: r,
					type2: i,
					flag: a,
					value: o
				};
			} else t[n.name] === void 0 ? typeof n.id == `number` ? (t[n.name] = Object.create(null), t[n.name][n.id] = n) : t[n.name] = n : n.name === `PoseNode` ? (Array.isArray(t[n.name]) || (t[n.name] = [t[n.name]]), t[n.name].push(n)) : t[n.name][n.id] === void 0 && (t[n.name][n.id] = n);
		}
		parseProperty(e) {
			let t = e.getString(1), n;
			switch (t) {
				case `C`: return e.getBoolean();
				case `D`: return e.getFloat64();
				case `F`: return e.getFloat32();
				case `I`: return e.getInt32();
				case `L`: return e.getInt64();
				case `R`: return n = e.getUint32(), e.getArrayBuffer(n);
				case `S`: return n = e.getUint32(), e.getString(n);
				case `Y`: return e.getInt16();
				case `b`:
				case `c`:
				case `d`:
				case `f`:
				case `i`:
				case `l`:
					let r = e.getUint32(), i = e.getUint32(), a = e.getUint32();
					if (i === 0) switch (t) {
						case `b`:
						case `c`: return e.getBooleanArray(r);
						case `d`: return e.getFloat64Array(r);
						case `f`: return e.getFloat32Array(r);
						case `i`: return e.getInt32Array(r);
						case `l`: return e.getInt64Array(r);
					}
					let o = t === `b` || t === `c` ? 1 : t === `f` || t === `i` ? 4 : 8, u = new W$1(unzlibSync(new Uint8Array(e.getArrayBuffer(a)), { out: new Uint8Array(r * o) }).buffer);
					switch (t) {
						case `b`:
						case `c`: return u.getBooleanArray(r);
						case `d`: return u.getFloat64Array(r);
						case `f`: return u.getFloat32Array(r);
						case `i`: return u.getInt32Array(r);
						case `l`: return u.getInt64Array(r);
					}
					break;
				default: throw Error(`THREE.FBXLoader: Unknown property type ` + t);
			}
		}
	};
	var W$1 = class {
		constructor(e, t) {
			this.dv = new DataView(e), this.offset = 0, this.littleEndian = t === void 0 || t, this._textDecoder = new TextDecoder();
		}
		getOffset() {
			return this.offset;
		}
		size() {
			return this.dv.buffer.byteLength;
		}
		skip(e) {
			this.offset += e;
		}
		getBoolean() {
			return (this.getUint8() & 1) == 1;
		}
		getBooleanArray(e) {
			let t = [];
			for (let n = 0; n < e; n++) t.push(this.getBoolean());
			return t;
		}
		getUint8() {
			let e = this.dv.getUint8(this.offset);
			return this.offset += 1, e;
		}
		getInt16() {
			let e = this.dv.getInt16(this.offset, this.littleEndian);
			return this.offset += 2, e;
		}
		getInt32() {
			let e = this.dv.getInt32(this.offset, this.littleEndian);
			return this.offset += 4, e;
		}
		getInt32Array(e) {
			let t = [];
			for (let n = 0; n < e; n++) t.push(this.getInt32());
			return t;
		}
		getUint32() {
			let e = this.dv.getUint32(this.offset, this.littleEndian);
			return this.offset += 4, e;
		}
		getInt64() {
			let e, t;
			return this.littleEndian ? (e = this.getUint32(), t = this.getUint32()) : (t = this.getUint32(), e = this.getUint32()), t & 2147483648 ? (t = ~t | 0, e = ~e | 0, e === 4294967295 && (t = t + 1 | 0), e = e + 1 | 0, -(t * 4294967296 + e)) : t * 4294967296 + e;
		}
		getInt64Array(e) {
			let t = [];
			for (let n = 0; n < e; n++) t.push(this.getInt64());
			return t;
		}
		getUint64() {
			let e, t;
			return this.littleEndian ? (e = this.getUint32(), t = this.getUint32()) : (t = this.getUint32(), e = this.getUint32()), t * 4294967296 + e;
		}
		getFloat32() {
			let e = this.dv.getFloat32(this.offset, this.littleEndian);
			return this.offset += 4, e;
		}
		getFloat32Array(e) {
			let t = [];
			for (let n = 0; n < e; n++) t.push(this.getFloat32());
			return t;
		}
		getFloat64() {
			let e = this.dv.getFloat64(this.offset, this.littleEndian);
			return this.offset += 8, e;
		}
		getFloat64Array(e) {
			let t = [];
			for (let n = 0; n < e; n++) t.push(this.getFloat64());
			return t;
		}
		getArrayBuffer(e) {
			let t = this.dv.buffer.slice(this.offset, this.offset + e);
			return this.offset += e, t;
		}
		getString(e) {
			let t = this.offset, n = new Uint8Array(this.dv.buffer, t, e);
			this.skip(e);
			let r = n.indexOf(0);
			return r >= 0 && (n = new Uint8Array(this.dv.buffer, t, r)), this._textDecoder.decode(n);
		}
	};
	function ue(e) {
		return e.byteLength >= 21 && $$1(e, 0, 21) === `Kaydara FBX Binary  \0`;
	}
	function de(e) {
		let t = [
			`K`,
			`a`,
			`y`,
			`d`,
			`a`,
			`r`,
			`a`,
			`\\`,
			`F`,
			`B`,
			`X`,
			`\\`,
			`B`,
			`i`,
			`n`,
			`a`,
			`r`,
			`y`,
			`\\`,
			`\\`
		], n = 0;
		function r(t) {
			let r = e[t - 1];
			return e = e.slice(n + t), n++, r;
		}
		for (let e = 0; e < t.length; ++e) if (r(1) === t[e]) return !1;
		return !0;
	}
	function G$1(e) {
		let t = e.match(/FBXVersion: (\d+)/);
		if (t) return parseInt(t[1]);
		throw Error(`THREE.FBXLoader: Cannot find the version number for the file given.`);
	}
	function K$1(e) {
		return e / 46186158e3;
	}
	var fe = [];
	function q$1(e, t, n, r) {
		let i;
		switch (r.mappingType) {
			case `ByPolygonVertex`:
				i = e;
				break;
			case `ByPolygon`:
				i = t;
				break;
			case `ByVertice`:
				i = n;
				break;
			case `AllSame`:
				i = r.indices[0];
				break;
			default: console.warn(`THREE.FBXLoader: unknown attribute mapping type ` + r.mappingType);
		}
		r.referenceType === `IndexToDirect` && (i = r.indices[i]);
		let a = i * r.dataSize, o = a + r.dataSize;
		return me(fe, r.buffer, a, o);
	}
	var J$1 = new Hi();
	var Y$1 = new R$3();
	function X$1(e) {
		let t = new V$5(), n = new V$5(), r = new V$5(), i = new V$5(), a = new V$5(), o = new V$5(), s = new V$5(), c = new V$5(), l = new V$5(), u = new V$5(), d = new V$5(), f = new V$5(), p = e.inheritType ? e.inheritType : 0;
		e.translation && t.setPosition(Y$1.fromArray(e.translation));
		let m = Z$1(0);
		if (e.preRotation) {
			let t = e.preRotation.map(si.degToRad);
			t.push(m), n.makeRotationFromEuler(J$1.fromArray(t));
		}
		if (e.rotation) {
			let t = e.rotation.map(si.degToRad);
			t.push(e.eulerOrder || m), r.makeRotationFromEuler(J$1.fromArray(t));
		}
		if (e.postRotation) {
			let t = e.postRotation.map(si.degToRad);
			t.push(m), i.makeRotationFromEuler(J$1.fromArray(t)), i.invert();
		}
		e.scale && a.scale(Y$1.fromArray(e.scale)), e.scalingOffset && s.setPosition(Y$1.fromArray(e.scalingOffset)), e.scalingPivot && o.setPosition(Y$1.fromArray(e.scalingPivot)), e.rotationOffset && c.setPosition(Y$1.fromArray(e.rotationOffset)), e.rotationPivot && l.setPosition(Y$1.fromArray(e.rotationPivot)), e.parentMatrixWorld && (d.copy(e.parentMatrix), u.copy(e.parentMatrixWorld));
		let h = n.clone().multiply(r).multiply(i), g = new V$5();
		g.extractRotation(u);
		let v = new V$5();
		v.copyPosition(u);
		let b = v.clone().invert().multiply(u), x = g.clone().invert().multiply(b), S = a, C = new V$5();
		if (p === 0) C.copy(g).multiply(h).multiply(x).multiply(S);
		else if (p === 1) C.copy(g).multiply(x).multiply(h).multiply(S);
		else {
			let e = new V$5().scale(new R$3().setFromMatrixScale(d)).clone().invert(), t = x.clone().multiply(e);
			C.copy(g).multiply(h).multiply(t).multiply(S);
		}
		let w = l.clone().invert(), T = o.clone().invert(), E = t.clone().multiply(c).multiply(l).multiply(n).multiply(r).multiply(i).multiply(w).multiply(s).multiply(o).multiply(a).multiply(T), D = new V$5().copyPosition(E), O = u.clone().multiply(D);
		return f.copyPosition(O), E = f.clone().multiply(C), E.premultiply(u.invert()), E;
	}
	function Z$1(e) {
		e ||= 0;
		let t = [
			`ZYX`,
			`YZX`,
			`XZY`,
			`ZXY`,
			`YXZ`,
			`XYZ`
		];
		return e === 6 ? (console.warn(`THREE.FBXLoader: unsupported Euler Order: Spherical XYZ. Animations and rotations may be incorrect.`), t[0]) : t[e];
	}
	function Q$1(e) {
		return e.split(`,`).map(function(e) {
			return parseFloat(e);
		});
	}
	function $$1(e, t, n) {
		return t === void 0 && (t = 0), n === void 0 && (n = e.byteLength), new TextDecoder().decode(new Uint8Array(e, t, n));
	}
	function pe(e, t) {
		for (let n = 0, r = e.length, i = t.length; n < i; n++, r++) e[r] = t[n];
	}
	function me(e, t, n, r) {
		for (let i = n, a = 0; i < r; i++, a++) e[a] = t[i];
		return e;
	}
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/MTLLoader.js
	var f = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(e, t, n, i) {
			let a = this, s = this.path === `` ? bf.extractUrlBase(e) : this.path, c = new Rd(this.manager);
			c.setPriority(this.priority), c.setCache(this.cache), c.setPath(this.path), c.setRequestHeader(this.requestHeader), c.setWithCredentials(this.withCredentials), c.load(e, function(n) {
				try {
					t(a.parse(n, s));
				} catch (t) {
					i ? i(t) : console.error(t), a.manager.itemError(e);
				}
			}, n, i);
		}
		setMaterialOptions(e) {
			return this.materialOptions = e, this;
		}
		parse(e, t) {
			let n = e.split(`
`), r = {}, i = /\s+/, a = {};
			for (let e = 0; e < n.length; e++) {
				let t = n[e];
				if (t = t.trim(), t.length === 0 || t.charAt(0) === `#`) continue;
				let o = t.indexOf(` `), s = o >= 0 ? t.substring(0, o) : t;
				s = s.toLowerCase();
				let c = o >= 0 ? t.substring(o + 1) : ``;
				if (c = c.trim(), s === `newmtl`) r = { name: c }, a[c] = r;
				else if (s === `ka` || s === `kd` || s === `ks` || s === `ke`) {
					let e = c.split(i, 3);
					r[s] = [
						parseFloat(e[0]),
						parseFloat(e[1]),
						parseFloat(e[2])
					];
				} else r[s] = c;
			}
			let o = new p$1(this.resourcePath || t, this.materialOptions);
			return o.setCrossOrigin(this.crossOrigin), o.setManager(this.manager), o.priority = this.priority, o.cache = this.cache, o.setMaterials(a), o;
		}
	};
	var p$1 = class {
		constructor(e = ``, t = {}) {
			this.baseUrl = e, this.options = t, this.materialsInfo = {}, this.materials = {}, this.materialsArray = [], this.nameLookup = {}, this.crossOrigin = `anonymous`, this.priority = `auto`, this.cache = `default`, this.side = this.options.side === void 0 ? 0 : this.options.side, this.wrap = this.options.wrap === void 0 ? Pe : this.options.wrap;
		}
		setCrossOrigin(e) {
			return this.crossOrigin = e, this;
		}
		setManager(e) {
			this.manager = e;
		}
		setMaterials(e) {
			this.materialsInfo = this.convert(e), this.materials = {}, this.materialsArray = [], this.nameLookup = {};
		}
		convert(e) {
			if (!this.options) return e;
			let t = {};
			for (let n in e) {
				let r = e[n], i = {};
				t[n] = i;
				for (let e in r) {
					let t = !0, n = r[e], a = e.toLowerCase();
					switch (a) {
						case `kd`:
						case `ka`:
						case `ks`: this.options && this.options.normalizeRGB && (n = [
							n[0] / 255,
							n[1] / 255,
							n[2] / 255
						]), this.options && this.options.ignoreZeroRGBs && n[0] === 0 && n[1] === 0 && n[2] === 0 && (t = !1);
					}
					t && (i[a] = n);
				}
			}
			return t;
		}
		preload() {
			for (let e in this.materialsInfo) this.create(e);
		}
		getIndex(e) {
			return this.nameLookup[e];
		}
		getAsArray() {
			let e = 0;
			for (let t in this.materialsInfo) this.materialsArray[e] = this.create(t), this.nameLookup[t] = e, e++;
			return this.materialsArray;
		}
		create(e) {
			return this.materials[e] === void 0 && this.createMaterial_(e), this.materials[e];
		}
		createMaterial_(n) {
			let r = this, i = this.materialsInfo[n], a = {
				name: n,
				side: this.side
			};
			function o(e, t) {
				return typeof t != `string` || t === `` ? `` : /^https?:\/\//i.test(t) ? t : e + t;
			}
			function c(e, t) {
				if (a[e]) return;
				let n = r.getTextureParams(t, a), i = r.loadTexture(o(r.baseUrl, n.url));
				i.repeat.copy(n.scale), i.offset.copy(n.offset), i.wrapS = r.wrap, i.wrapT = r.wrap, (e === `map` || e === `emissiveMap`) && (i.colorSpace = "srgb"), a[e] = i;
			}
			for (let n in i) {
				let r = i[n], o;
				if (r !== ``) switch (n.toLowerCase()) {
					case `kd`:
						a.color = gi.colorSpaceToWorking(new U$3().fromArray(r), Sn);
						break;
					case `ks`:
						a.specular = gi.colorSpaceToWorking(new U$3().fromArray(r), Sn);
						break;
					case `ke`:
						a.emissive = gi.colorSpaceToWorking(new U$3().fromArray(r), Sn);
						break;
					case `map_kd`:
						c(`map`, r);
						break;
					case `map_ks`:
						c(`specularMap`, r);
						break;
					case `map_ke`:
						c(`emissiveMap`, r);
						break;
					case `norm`:
						c(`normalMap`, r);
						break;
					case `map_bump`:
					case `bump`:
						c(`bumpMap`, r);
						break;
					case `disp`:
						c(`displacementMap`, r);
						break;
					case `map_d`:
						c(`alphaMap`, r), a.transparent = !0;
						break;
					case `ns`:
						a.shininess = parseFloat(r);
						break;
					case `d`:
						o = parseFloat(r), o < 1 && (a.opacity = o, a.transparent = !0);
						break;
					case `tr`: o = parseFloat(r), this.options && this.options.invertTrProperty && (o = 1 - o), o > 0 && (a.opacity = 1 - o, a.transparent = !0);
				}
			}
			return this.materials[n] = new Ju(a), this.materials[n];
		}
		getTextureParams(e, t) {
			let n = {
				scale: new L$2(1, 1),
				offset: new L$2(0, 0)
			}, r = e.split(/\s+/), i;
			return i = r.indexOf(`-bm`), i >= 0 && (t.bumpScale = parseFloat(r[i + 1]), r.splice(i, 2)), i = r.indexOf(`-mm`), i >= 0 && (t.displacementBias = parseFloat(r[i + 1]), t.displacementScale = parseFloat(r[i + 2]), r.splice(i, 3)), i = r.indexOf(`-s`), i >= 0 && (n.scale.set(parseFloat(r[i + 1]), parseFloat(r[i + 2])), r.splice(i, 4)), i = r.indexOf(`-o`), i >= 0 && (n.offset.set(parseFloat(r[i + 1]), parseFloat(r[i + 2])), r.splice(i, 4)), n.url = r.join(` `).trim(), n;
		}
		loadTexture(e, t, r, i, a) {
			let o = this.manager === void 0 ? Pd : this.manager, s = o.getHandler(e);
			s === null && (s = new Gd(o), s.setPriority(this.priority), s.setCache(this.cache)), s.setCrossOrigin && s.setCrossOrigin(this.crossOrigin);
			let c = s.load(e, r, i, a);
			return t !== void 0 && (c.mapping = t), c;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/OBJLoader.js
	var h$3 = /^[og]\s*(.+)?/;
	var g$3 = /^mtllib /;
	var _$2 = /^usemtl /;
	var v$2 = /^usemap /;
	var y$2 = /\s+/;
	var b$2 = new R$3();
	var x$1 = new R$3();
	var S$1 = new R$3();
	var C$2 = new R$3();
	var w$1 = new R$3();
	var T$1 = new U$3();
	function E$2() {
		let e = {
			objects: [],
			object: {},
			vertices: [],
			normals: [],
			colors: [],
			uvs: [],
			materials: {},
			materialLibraries: [],
			startObject: function(e, t) {
				if (this.object && this.object.fromDeclaration === !1) {
					this.object.name = e, this.object.fromDeclaration = t !== !1;
					return;
				}
				let n = this.object && typeof this.object.currentMaterial == `function` ? this.object.currentMaterial() : void 0;
				if (this.object && typeof this.object._finalize == `function` && this.object._finalize(!0), this.object = {
					name: e || ``,
					fromDeclaration: t !== !1,
					geometry: {
						vertices: [],
						normals: [],
						colors: [],
						uvs: [],
						hasUVIndices: !1
					},
					materials: [],
					smooth: !0,
					startMaterial: function(e, t) {
						let n = this._finalize(!1);
						n && (n.inherited || n.groupCount <= 0) && this.materials.splice(n.index, 1);
						let r = {
							index: this.materials.length,
							name: e || ``,
							mtllib: Array.isArray(t) && t.length > 0 ? t[t.length - 1] : ``,
							smooth: n === void 0 ? this.smooth : n.smooth,
							groupStart: n === void 0 ? 0 : n.groupEnd,
							groupEnd: -1,
							groupCount: -1,
							inherited: !1,
							clone: function(e) {
								let t = {
									index: typeof e == `number` ? e : this.index,
									name: this.name,
									mtllib: this.mtllib,
									smooth: this.smooth,
									groupStart: 0,
									groupEnd: -1,
									groupCount: -1,
									inherited: !1
								};
								return t.clone = this.clone.bind(t), t;
							}
						};
						return this.materials.push(r), r;
					},
					currentMaterial: function() {
						if (this.materials.length > 0) return this.materials[this.materials.length - 1];
					},
					_finalize: function(e) {
						let t = this.currentMaterial();
						if (t && t.groupEnd === -1 && (t.groupEnd = this.geometry.vertices.length / 3, t.groupCount = t.groupEnd - t.groupStart, t.inherited = !1), e && this.materials.length > 1) for (let e = this.materials.length - 1; e >= 0; e--) this.materials[e].groupCount <= 0 && this.materials.splice(e, 1);
						return e && this.materials.length === 0 && this.materials.push({
							name: ``,
							smooth: this.smooth
						}), t;
					}
				}, n && n.name && typeof n.clone == `function`) {
					let e = n.clone(0);
					e.inherited = !0, this.object.materials.push(e);
				}
				this.objects.push(this.object);
			},
			finalize: function() {
				this.object && typeof this.object._finalize == `function` && this.object._finalize(!0);
			},
			parseVertexIndex: function(e, t) {
				let n = parseInt(e, 10);
				return (n >= 0 ? n - 1 : n + t / 3) * 3;
			},
			parseNormalIndex: function(e, t) {
				let n = parseInt(e, 10);
				return (n >= 0 ? n - 1 : n + t / 3) * 3;
			},
			parseUVIndex: function(e, t) {
				let n = parseInt(e, 10);
				return (n >= 0 ? n - 1 : n + t / 2) * 2;
			},
			addVertex: function(e, t, n) {
				let r = this.vertices, i = this.object.geometry.vertices;
				i.push(r[e + 0], r[e + 1], r[e + 2]), i.push(r[t + 0], r[t + 1], r[t + 2]), i.push(r[n + 0], r[n + 1], r[n + 2]);
			},
			addVertexPoint: function(e) {
				let t = this.vertices;
				this.object.geometry.vertices.push(t[e + 0], t[e + 1], t[e + 2]);
			},
			addVertexLine: function(e) {
				let t = this.vertices;
				this.object.geometry.vertices.push(t[e + 0], t[e + 1], t[e + 2]);
			},
			addNormal: function(e, t, n) {
				let r = this.normals, i = this.object.geometry.normals;
				i.push(r[e + 0], r[e + 1], r[e + 2]), i.push(r[t + 0], r[t + 1], r[t + 2]), i.push(r[n + 0], r[n + 1], r[n + 2]);
			},
			addFaceNormal: function(e, t, n) {
				let r = this.vertices, i = this.object.geometry.normals;
				b$2.fromArray(r, e), x$1.fromArray(r, t), S$1.fromArray(r, n), w$1.subVectors(S$1, x$1), C$2.subVectors(b$2, x$1), w$1.cross(C$2), w$1.normalize(), i.push(w$1.x, w$1.y, w$1.z), i.push(w$1.x, w$1.y, w$1.z), i.push(w$1.x, w$1.y, w$1.z);
			},
			addColor: function(e, t, n) {
				let r = this.colors, i = this.object.geometry.colors;
				r[e] !== void 0 && i.push(r[e + 0], r[e + 1], r[e + 2]), r[t] !== void 0 && i.push(r[t + 0], r[t + 1], r[t + 2]), r[n] !== void 0 && i.push(r[n + 0], r[n + 1], r[n + 2]);
			},
			addUV: function(e, t, n) {
				let r = this.uvs, i = this.object.geometry.uvs;
				i.push(r[e + 0], r[e + 1]), i.push(r[t + 0], r[t + 1]), i.push(r[n + 0], r[n + 1]);
			},
			addDefaultUV: function() {
				let e = this.object.geometry.uvs;
				e.push(0, 0), e.push(0, 0), e.push(0, 0);
			},
			addUVLine: function(e) {
				let t = this.uvs;
				this.object.geometry.uvs.push(t[e + 0], t[e + 1]);
			},
			addFace: function(e, t, n, r, i, a, o, s, c) {
				let l = this.vertices.length, u = this.parseVertexIndex(e, l), d = this.parseVertexIndex(t, l), f = this.parseVertexIndex(n, l);
				if (this.addVertex(u, d, f), this.addColor(u, d, f), o !== void 0 && o !== ``) {
					let e = this.normals.length;
					u = this.parseNormalIndex(o, e), d = this.parseNormalIndex(s, e), f = this.parseNormalIndex(c, e), this.addNormal(u, d, f);
				} else this.addFaceNormal(u, d, f);
				if (r !== void 0 && r !== ``) {
					let e = this.uvs.length;
					u = this.parseUVIndex(r, e), d = this.parseUVIndex(i, e), f = this.parseUVIndex(a, e), this.addUV(u, d, f), this.object.geometry.hasUVIndices = !0;
				} else this.addDefaultUV();
			},
			addPointGeometry: function(e) {
				this.object.geometry.type = `Points`;
				let t = this.vertices.length;
				for (let n = 0, r = e.length; n < r; n++) {
					let r = this.parseVertexIndex(e[n], t);
					this.addVertexPoint(r), this.addColor(r);
				}
			},
			addLineGeometry: function(e, t) {
				this.object.geometry.type = `Line`;
				let n = this.vertices.length, r = this.uvs.length;
				for (let t = 0, r = e.length - 1; t < r; t++) this.addVertexLine(this.parseVertexIndex(e[t], n)), this.addVertexLine(this.parseVertexIndex(e[t + 1], n));
				for (let e = 0, n = t.length - 1; e < n; e++) this.addUVLine(this.parseUVIndex(t[e], r)), this.addUVLine(this.parseUVIndex(t[e + 1], r));
			}
		};
		return e.startObject(``, !1), e;
	}
	var D$2 = class extends Fd {
		constructor(e) {
			super(e), this.materials = null;
		}
		load(e, n, r, i) {
			let a = this, o = new Rd(this.manager);
			o.setPriority(this.priority), o.setCache(this.cache), o.setPath(this.path), o.setRequestHeader(this.requestHeader), o.setWithCredentials(this.withCredentials), o.load(e, function(t) {
				try {
					n(a.parse(t));
				} catch (t) {
					i ? i(t) : console.error(t), a.manager.itemError(e);
				}
			}, r, i);
		}
		setMaterials(e) {
			return this.materials = e, this;
		}
		parse(t) {
			let o = new E$2();
			t.indexOf(`\r
`) !== -1 && (t = t.replace(/\r\n/g, `
`)), t.indexOf(`\\
`) !== -1 && (t = t.replace(/\\\n/g, ``));
			let f = t.split(`
`), p = [];
			for (let e = 0, t = f.length; e < t; e++) {
				let t = f[e].trimStart();
				if (t.length === 0) continue;
				let n = t.charAt(0);
				if (n !== `#`) {
					if (n === `v`) {
						let e = t.split(y$2);
						switch (e[0]) {
							case `v`:
								o.vertices.push(parseFloat(e[1]), parseFloat(e[2]), parseFloat(e[3])), e.length >= 7 ? (T$1.setRGB(parseFloat(e[4]), parseFloat(e[5]), parseFloat(e[6]), Sn), o.colors.push(T$1.r, T$1.g, T$1.b)) : o.colors.push(void 0, void 0, void 0);
								break;
							case `vn`:
								o.normals.push(parseFloat(e[1]), parseFloat(e[2]), parseFloat(e[3]));
								break;
							case `vt`: o.uvs.push(parseFloat(e[1]), parseFloat(e[2]));
						}
					} else if (n === `f`) {
						let e = t.slice(1).trim().split(y$2), n = [];
						for (let t = 0, r = e.length; t < r; t++) {
							let r = e[t];
							if (r.length > 0) {
								let e = r.split(`/`);
								n.push(e);
							}
						}
						let r = n[0];
						for (let e = 1, t = n.length - 1; e < t; e++) {
							let t = n[e], i = n[e + 1];
							o.addFace(r[0], t[0], i[0], r[1], t[1], i[1], r[2], t[2], i[2]);
						}
					} else if (n === `l`) {
						let e = t.substring(1).trim().split(y$2), n = [], r = [];
						if (t.indexOf(`/`) === -1) n = e;
						else for (let t = 0, i = e.length; t < i; t++) {
							let i = e[t].split(`/`);
							i[0] !== `` && n.push(i[0]), i[1] !== `` && r.push(i[1]);
						}
						o.addLineGeometry(n, r);
					} else if (n === `p`) {
						let e = t.slice(1).trim().split(y$2);
						o.addPointGeometry(e);
					} else if ((p = h$3.exec(t)) !== null) {
						let e = (` ` + p[0].slice(1).trim()).slice(1);
						o.startObject(e);
					} else if (_$2.test(t)) o.object.startMaterial(t.substring(7).trim(), o.materialLibraries);
					else if (g$3.test(t)) o.materialLibraries.push(t.substring(7).trim());
					else if (v$2.test(t)) console.warn(`THREE.OBJLoader: Rendering identifier "usemap" not supported. Textures must be defined in MTL files.`);
					else if (n === `s`) {
						if (p = t.split(` `), p.length > 1) {
							let e = p[1].trim().toLowerCase();
							o.object.smooth = e !== `0` && e !== `off`;
						} else o.object.smooth = !0;
						let e = o.object.currentMaterial();
						e && (e.smooth = o.object.smooth);
					} else {
						if (t === `\0`) continue;
						console.warn(`THREE.OBJLoader: Unexpected line: "` + t + `"`);
					}
				}
			}
			o.finalize();
			let b = new sa();
			if (b.materialLibraries = [].concat(o.materialLibraries), o.objects.length !== 1 || o.objects[0].geometry.vertices.length !== 0) for (let t = 0, r = o.objects.length; t < r; t++) {
				let r = o.objects[t], f = r.geometry, p = r.materials, m = f.type === `Line`, h = f.type === `Points`, g = !1;
				if (f.vertices.length === 0) continue;
				let _ = new J$3();
				_.setAttribute(`position`, new K$2(f.vertices, 3)), f.normals.length > 0 && _.setAttribute(`normal`, new K$2(f.normals, 3)), f.colors.length > 0 && (g = !0, _.setAttribute(`color`, new K$2(f.colors, 3))), f.hasUVIndices === !0 && _.setAttribute(`uv`, new K$2(f.uvs, 2));
				let v = [];
				for (let e = 0, t = p.length; e < t; e++) {
					let t = p[e], n = t.name + `_` + t.smooth + `_` + g, r = o.materials[n];
					if (this.materials !== null) {
						if (r = this.materials.create(t.name), m && r && !(r instanceof pc)) {
							let e = new pc();
							Y$3.prototype.copy.call(e, r), e.color.copy(r.color), r = e;
						} else if (h && r && !(r instanceof Dc)) {
							let e = new Dc({
								size: 10,
								sizeAttenuation: !1
							});
							Y$3.prototype.copy.call(e, r), e.color.copy(r.color), e.map = r.map, r = e;
						}
					}
					r === void 0 && (r = m ? new pc() : h ? new Dc({
						size: 1,
						sizeAttenuation: !1
					}) : new Ju(), r.name = t.name, r.flatShading = !t.smooth, r.vertexColors = g, o.materials[n] = r), v.push(r);
				}
				let y;
				if (v.length > 1) {
					for (let e = 0, t = p.length; e < t; e++) {
						let t = p[e];
						_.addGroup(t.groupStart, t.groupCount, e);
					}
					y = m ? new Tc(_, v) : h ? new Mc(_, v) : new ms(_, v);
				} else y = m ? new Tc(_, v[0]) : h ? new Mc(_, v[0]) : new ms(_, v[0]);
				y.name = r.name, b.add(y);
			}
			else if (o.vertices.length > 0) {
				let t = new Dc({
					size: 1,
					sizeAttenuation: !1
				}), r = new J$3();
				r.setAttribute(`position`, new K$2(o.vertices, 3)), o.colors.length > 0 && o.colors[0] !== void 0 && (r.setAttribute(`color`, new K$2(o.colors, 3)), t.vertexColors = !0);
				let i = new Mc(r, t);
				b.add(i);
			}
			return b;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/PLYLoader.js
	var p = new U$3();
	var m$2 = class extends Fd {
		constructor(e) {
			super(e), this.propertyNameMapping = {}, this.customPropertyMapping = {};
		}
		load(e, n, r, i) {
			let a = this, o = new Rd(this.manager);
			o.setPriority(this.priority), o.setCache(this.cache), o.setPath(this.path), o.setResponseType(`arraybuffer`), o.setRequestHeader(this.requestHeader), o.setWithCredentials(this.withCredentials), o.load(e, function(t) {
				try {
					n(a.parse(t));
				} catch (t) {
					i ? i(t) : console.error(t), a.manager.itemError(e);
				}
			}, r, i);
		}
		setPropertyNameMapping(e) {
			this.propertyNameMapping = e;
		}
		setCustomPropertyNameMapping(e) {
			this.customPropertyMapping = e;
		}
		parse(t) {
			function n(e, t = 0) {
				let n = /^ply([\s\S]*)end_header(\r\n|\r|\n)/, r = ``, i = n.exec(e);
				i !== null && (r = i[1]);
				let a = {
					comments: [],
					elements: [],
					headerLength: t,
					objInfo: ``
				}, o = r.split(/\r\n|\r|\n/), s;
				function c(e, t) {
					let n = { type: e[0] };
					return n.type === `list` ? (n.name = e[3], n.countType = e[1], n.itemType = e[2]) : n.name = e[1], n.name in t && (n.name = t[n.name]), n;
				}
				for (let e = 0; e < o.length; e++) {
					let t = o[e];
					if (t = t.trim(), t === ``) continue;
					let n = t.split(/\s+/), r = n.shift();
					switch (t = n.join(` `), r) {
						case `format`:
							a.format = n[0], a.version = n[1];
							break;
						case `comment`:
							a.comments.push(t);
							break;
						case `element`:
							s !== void 0 && a.elements.push(s), s = {}, s.name = n[0], s.count = parseInt(n[1]), s.properties = [];
							break;
						case `property`:
							s.properties.push(c(n, k.propertyNameMapping));
							break;
						case `obj_info`:
							a.objInfo = t;
							break;
						default: console.log(`unhandled`, r, n);
					}
				}
				return s !== void 0 && a.elements.push(s), a;
			}
			function s(e, t) {
				switch (t) {
					case `char`:
					case `uchar`:
					case `short`:
					case `ushort`:
					case `int`:
					case `uint`:
					case `int8`:
					case `uint8`:
					case `int16`:
					case `uint16`:
					case `int32`:
					case `uint32`: return parseInt(e);
					case `float`:
					case `double`:
					case `float32`:
					case `float64`: return parseFloat(e);
				}
			}
			function d(e, t) {
				let n = {};
				for (let r = 0; r < e.length; r++) {
					if (t.empty()) return null;
					if (e[r].type === `list`) {
						let i = [], a = s(t.next(), e[r].countType);
						for (let n = 0; n < a; n++) {
							if (t.empty()) return null;
							i.push(s(t.next(), e[r].itemType));
						}
						n[e[r].name] = i;
					} else n[e[r].name] = s(t.next(), e[r].type);
				}
				return n;
			}
			function m() {
				let e = {
					indices: [],
					vertices: [],
					normals: [],
					uvs: [],
					faceVertexUvs: [],
					colors: [],
					faceVertexColors: [],
					descriptors: {}
				};
				for (let t of Object.keys(k.customPropertyMapping)) e[t] = [];
				return e;
			}
			function _(e) {
				switch (e) {
					case `int8`:
					case `char`: return Xa;
					case `uint8`:
					case `uchar`: return Za;
					case `int16`:
					case `short`: return $a;
					case `uint16`:
					case `ushort`: return eo;
					case `int32`:
					case `int`: return to;
					case `uint32`:
					case `uint`: return no;
					case `float32`:
					case `float`: return K$2;
					case `float64`:
					case `double`: return h$2;
				}
			}
			function v(e) {
				switch (e) {
					case `uchar`:
					case `uint8`: return 1 / 255;
					case `ushort`:
					case `uint16`: return 1 / 65535;
					case `float`:
					case `float32`:
					case `double`:
					case `float64`: return 1;
					default: return 1 / 255;
				}
			}
			function y(e) {
				return e === `float` || e === `float32` || e === `double` || e === `float64`;
			}
			function b(e) {
				function t(t) {
					for (let n of t) {
						let t = e.find((e) => e.name === n);
						if (t) return t;
					}
					return null;
				}
				let n = t([
					`x`,
					`px`,
					`posx`
				]), r = t([
					`y`,
					`py`,
					`posy`
				]), i = t([
					`z`,
					`pz`,
					`posz`
				]), a = t([`nx`, `normalx`]), o = t([`ny`, `normaly`]), s = t([`nz`, `normalz`]), c = t([
					`s`,
					`u`,
					`texture_u`,
					`tx`
				]), l = t([
					`t`,
					`v`,
					`texture_v`,
					`ty`
				]), u = t([
					`red`,
					`diffuse_red`,
					`r`,
					`diffuse_r`
				]), d = t([
					`green`,
					`diffuse_green`,
					`g`,
					`diffuse_g`
				]), f = t([
					`blue`,
					`diffuse_blue`,
					`b`,
					`diffuse_b`
				]), p = t([`texcoord`]), m = {};
				for (let t of Object.keys(k.customPropertyMapping)) {
					let n = k.customPropertyMapping[t].map((t) => e.find((e) => e.name === t)), r = n.filter((e) => e).map((e) => e.type);
					m[t] = {
						type: r.length > 0 && r.every((e) => e === r[0]) ? r[0] : `float32`,
						usage: n.every((e) => e !== void 0)
					};
				}
				return {
					position: {
						names: [
							n ? n.name : `x`,
							r ? r.name : `y`,
							i ? i.name : `z`
						],
						type: n ? n.type : `float32`,
						usage: !!(n && r && i)
					},
					normal: {
						names: [
							a ? a.name : `nx`,
							o ? o.name : `ny`,
							s ? s.name : `nz`
						],
						type: a ? a.type : `float32`,
						usage: !!(a && o && s)
					},
					uv: {
						names: [c ? c.name : `s`, l ? l.name : `t`],
						type: c ? c.type : `float32`,
						usage: !!(c && l)
					},
					texcoord: {
						type: p ? p.itemType : `float32`,
						usage: !!p
					},
					color: {
						names: [
							u ? u.name : `red`,
							d ? d.name : `green`,
							f ? f.name : `blue`
						],
						type: u ? u.type : `uchar`,
						usage: !!(u && d && f)
					},
					custom: m
				};
			}
			function x(e, t) {
				let n = m(), r = /end_header\s+(\S[\s\S]*\S|\S)\s*$/, i, a;
				i = (a = r.exec(e)) === null ? [] : a[1].split(/\s+/);
				let o = new g$2(i);
				loop: for (let e = 0; e < t.elements.length; e++) {
					let r = t.elements[e], i = b(r.properties);
					n.descriptors[r.name] = i;
					for (let e = 0; e < r.count; e++) {
						let e = d(r.properties, o);
						if (!e) break loop;
						C(n, r.name, e, i);
					}
				}
				return S(n);
			}
			function S(t) {
				let n = new J$3(), r = t.descriptors.vertex;
				t.indices.length > 0 && n.setIndex(t.indices);
				let i = _(r ? r.position.type : `float32`);
				if (n.setAttribute(`position`, new i(t.vertices, 3)), t.normals.length > 0) {
					let e = _(r.normal.type);
					n.setAttribute(`normal`, new e(t.normals, 3));
				}
				if (t.uvs.length > 0) {
					let e = _(r.uv.type);
					n.setAttribute(`uv`, new e(t.uvs, 2));
				}
				if (t.colors.length > 0) {
					let e = r.color.type, i = !y(e), a = _(e);
					n.setAttribute(`color`, new a(t.colors, 3, i));
				}
				for (let e of Object.keys(k.customPropertyMapping)) if (t[e].length > 0) {
					let i = _(r.custom[e].type);
					n.setAttribute(e, new i(t[e], k.customPropertyMapping[e].length));
				}
				if (t.faceVertexUvs.length > 0 || t.faceVertexColors.length > 0) {
					if (n = n.toNonIndexed(), t.faceVertexUvs.length > 0) {
						let e = _(t.descriptors.face.texcoord.type);
						n.setAttribute(`uv`, new e(t.faceVertexUvs, 2));
					}
					if (t.faceVertexColors.length > 0) {
						let e = t.descriptors.face.color.type, r = !y(e), i = _(e);
						n.setAttribute(`color`, new i(t.faceVertexColors, 3, r));
					}
				}
				return n.computeBoundingSphere(), n;
			}
			function C(e, t, n, r) {
				if (t === `vertex`) {
					let { position: t, normal: i, uv: a, color: o } = r;
					if (t.usage && e.vertices.push(n[t.names[0]], n[t.names[1]], n[t.names[2]]), i.usage && e.normals.push(n[i.names[0]], n[i.names[1]], n[i.names[2]]), a.usage && e.uvs.push(n[a.names[0]], n[a.names[1]]), o.usage) {
						let t = v(o.type), r = y(o.type);
						p.setRGB(n[o.names[0]] * t, n[o.names[1]] * t, n[o.names[2]] * t, Sn);
						let i = 1 / t;
						e.colors.push(r ? p.r : Math.round(p.r * i), r ? p.g : Math.round(p.g * i), r ? p.b : Math.round(p.b * i));
					}
					for (let t of Object.keys(k.customPropertyMapping)) for (let r of k.customPropertyMapping[t]) e[t].push(n[r]);
				} else if (t === `face`) {
					let t = n.vertex_indices || n.vertex_index, i = n.texcoord;
					t.length === 3 ? (e.indices.push(t[0], t[1], t[2]), i && i.length === 6 && (e.faceVertexUvs.push(i[0], i[1]), e.faceVertexUvs.push(i[2], i[3]), e.faceVertexUvs.push(i[4], i[5]))) : t.length === 4 && (e.indices.push(t[0], t[1], t[2]), e.indices.push(t[0], t[2], t[3]), i && i.length === 8 && (e.faceVertexUvs.push(i[0], i[1]), e.faceVertexUvs.push(i[2], i[3]), e.faceVertexUvs.push(i[4], i[5]), e.faceVertexUvs.push(i[0], i[1]), e.faceVertexUvs.push(i[4], i[5]), e.faceVertexUvs.push(i[6], i[7])));
					let { color: a } = r;
					if (a.usage) {
						let r = v(a.type), i = y(a.type);
						p.setRGB(n[a.names[0]] * r, n[a.names[1]] * r, n[a.names[2]] * r, Sn);
						let o = 1 / r, s = i ? p.r : Math.round(p.r * o), c = i ? p.g : Math.round(p.g * o), l = i ? p.b : Math.round(p.b * o);
						e.faceVertexColors.push(s, c, l), e.faceVertexColors.push(s, c, l), e.faceVertexColors.push(s, c, l), t.length === 4 && (e.faceVertexColors.push(s, c, l), e.faceVertexColors.push(s, c, l), e.faceVertexColors.push(s, c, l));
					}
				}
			}
			function w(e, t) {
				let n = {}, r = 0;
				for (let i = 0; i < t.length; i++) {
					let a = t[i], o = a.valueReader;
					if (a.type === `list`) {
						let t = [], i = a.countReader.read(e + r);
						r += a.countReader.size;
						for (let n = 0; n < i; n++) t.push(o.read(e + r)), r += o.size;
						n[a.name] = t;
					} else n[a.name] = o.read(e + r), r += o.size;
				}
				return [n, r];
			}
			function T(e, t, n) {
				function r(e, t, n) {
					switch (t) {
						case `int8`:
						case `char`: return {
							read: (t) => e.getInt8(t),
							size: 1
						};
						case `uint8`:
						case `uchar`: return {
							read: (t) => e.getUint8(t),
							size: 1
						};
						case `int16`:
						case `short`: return {
							read: (t) => e.getInt16(t, n),
							size: 2
						};
						case `uint16`:
						case `ushort`: return {
							read: (t) => e.getUint16(t, n),
							size: 2
						};
						case `int32`:
						case `int`: return {
							read: (t) => e.getInt32(t, n),
							size: 4
						};
						case `uint32`:
						case `uint`: return {
							read: (t) => e.getUint32(t, n),
							size: 4
						};
						case `float32`:
						case `float`: return {
							read: (t) => e.getFloat32(t, n),
							size: 4
						};
						case `float64`:
						case `double`: return {
							read: (t) => e.getFloat64(t, n),
							size: 8
						};
					}
				}
				for (let i = 0, a = e.length; i < a; i++) {
					let a = e[i];
					a.type === `list` ? (a.countReader = r(t, a.countType, n), a.valueReader = r(t, a.itemType, n)) : a.valueReader = r(t, a.type, n);
				}
			}
			function E(e, t) {
				let n = m(), r = t.format === `binary_little_endian`, i = new DataView(e, t.headerLength), a, o = 0;
				for (let e = 0; e < t.elements.length; e++) {
					let s = t.elements[e], c = s.properties, l = b(c);
					n.descriptors[s.name] = l, T(c, i, r);
					for (let e = 0; e < s.count; e++) {
						a = w(o, c), o += a[1];
						let e = a[0];
						C(n, s.name, e, l);
					}
				}
				return S(n);
			}
			function D(e) {
				let t = 0, n = !0, r = ``, i = [], a = new TextDecoder().decode(e.subarray(0, 5)), o = /^ply\r\n/.test(a);
				do {
					let a = String.fromCharCode(e[t++]);
					a !== `
` && a !== `\r` ? r += a : (r === `end_header` && (n = !1), r !== `` && (i.push(r), r = ``));
				} while (n && t < e.length);
				return o === !0 && t++, {
					headerText: i.join(`\r`) + `\r`,
					headerLength: t
				};
			}
			let O, k = this;
			if (t instanceof ArrayBuffer) {
				let e = new Uint8Array(t), { headerText: r, headerLength: i } = D(e), a = n(r, i);
				O = a.format === `ascii` ? x(new TextDecoder().decode(e), a) : E(t, a);
			} else O = x(t, n(t));
			return O;
		}
	};
	var h$2 = class extends G$3 {
		constructor(e, t, n) {
			super(new Float64Array(e), t, n);
		}
	};
	var g$2 = class {
		constructor(e) {
			this.arr = e, this.i = 0;
		}
		empty() {
			return this.i >= this.arr.length;
		}
		next() {
			return this.arr[this.i++];
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/STLLoader.js
	var c$1 = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(e, t, n, i) {
			let a = this, o = new Rd(this.manager);
			o.setPriority(this.priority), o.setCache(this.cache), o.setPath(this.path), o.setResponseType(`arraybuffer`), o.setRequestHeader(this.requestHeader), o.setWithCredentials(this.withCredentials), o.load(e, function(n) {
				try {
					t(a.parse(n));
				} catch (t) {
					i ? i(t) : console.error(t), a.manager.itemError(e);
				}
			}, n, i);
		}
		parse(r) {
			function a(e) {
				let t = new DataView(e);
				if (84 + t.getUint32(80, !0) * 50 === t.byteLength) return !0;
				let n = [
					115,
					111,
					108,
					105,
					100
				];
				for (let e = 0; e < 5; e++) if (c(n, t, e)) return !1;
				return !0;
			}
			function c(e, t, n) {
				for (let r = 0, i = e.length; r < i; r++) if (e[r] !== t.getUint8(n + r)) return !1;
				return !0;
			}
			function l(r) {
				let i = new DataView(r), a = i.getUint32(80, !0), o, c, l, u = !1, d, f, p, m, h;
				for (let e = 0; e <= 70; e++) i.getUint32(e, !1) == 1129270351 && i.getUint8(e + 4) == 82 && i.getUint8(e + 5) == 61 && (u = !0, d = new Float32Array(a * 3 * 3), f = i.getUint8(e + 6) / 255, p = i.getUint8(e + 7) / 255, m = i.getUint8(e + 8) / 255, h = i.getUint8(e + 9) / 255);
				let g = new J$3(), _ = new Float32Array(a * 3 * 3), v = new Float32Array(a * 3 * 3), y = new U$3();
				for (let e = 0; e < a; e++) {
					let t = 84 + e * 50, n = i.getFloat32(t, !0), r = i.getFloat32(t + 4, !0), a = i.getFloat32(t + 8, !0);
					if (u) {
						let e = i.getUint16(t + 48, !0);
						e & 32768 ? (o = f, c = p, l = m) : (o = (e & 31) / 31, c = (e >> 5 & 31) / 31, l = (e >> 10 & 31) / 31);
					}
					for (let f = 1; f <= 3; f++) {
						let p = t + f * 12, m = e * 3 * 3 + (f - 1) * 3;
						_[m] = i.getFloat32(p, !0), _[m + 1] = i.getFloat32(p + 4, !0), _[m + 2] = i.getFloat32(p + 8, !0), v[m] = n, v[m + 1] = r, v[m + 2] = a, u && (y.setRGB(o, c, l, "srgb"), d[m] = y.r, d[m + 1] = y.g, d[m + 2] = y.b);
					}
				}
				return g.setAttribute(`position`, new G$3(_, 3)), g.setAttribute(`normal`, new G$3(v, 3)), u && (g.setAttribute(`color`, new G$3(d, 3)), g.hasColors = !0, g.alpha = h), g;
			}
			function u(e) {
				let n = new J$3(), r = /solid([\s\S]*?)endsolid/g, a = /facet([\s\S]*?)endfacet/g, s = /solid\s(.+)/, c = 0, l = `[\\s]+([+-]?(?:\\d*)(?:\\.\\d*)?(?:[eE][+-]?\\d+)?)`, u = RegExp(`vertex` + l + l + l, `g`), d = RegExp(`normal` + l + l + l, `g`), f = [], p = [], m = [], h = new R$3(), g, _ = 0, v = 0, y = 0;
				for (; (g = r.exec(e)) !== null;) {
					v = y;
					let e = g[0], t = (g = s.exec(e)) === null ? `` : g[1];
					for (m.push(t); (g = a.exec(e)) !== null;) {
						let e = 0, t = 0, n = g[0];
						for (; (g = d.exec(n)) !== null;) h.x = parseFloat(g[1]), h.y = parseFloat(g[2]), h.z = parseFloat(g[3]), t++;
						for (; (g = u.exec(n)) !== null;) f.push(parseFloat(g[1]), parseFloat(g[2]), parseFloat(g[3])), p.push(h.x, h.y, h.z), e++, y++;
						t !== 1 && console.error(`THREE.STLLoader: Something isn't right with the normal of face number ` + c), e !== 3 && console.error(`THREE.STLLoader: Something isn't right with the vertices of face number ` + c), c++;
					}
					let r = v, i = y - v;
					n.userData.groupNames = m, n.addGroup(r, i, _), _++;
				}
				return n.setAttribute(`position`, new K$2(f, 3)), n.setAttribute(`normal`, new K$2(p, 3)), n;
			}
			function d(e) {
				return typeof e == `string` ? e : new TextDecoder().decode(e);
			}
			function f(e) {
				if (typeof e == `string`) {
					let t = new Uint8Array(e.length);
					for (let n = 0; n < e.length; n++) t[n] = e.charCodeAt(n) & 255;
					return t.buffer || t;
				}
				return e;
			}
			let p = f(r);
			return a(p) ? l(p) : u(d(r));
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/TDSLoader.js
	var m$1 = class extends Fd {
		constructor(e) {
			super(e), this.debug = !1, this.group = null, this.materials = [], this.meshes = [];
		}
		load(e, t, n, r) {
			let a = this, o = this.path === `` ? bf.extractUrlBase(e) : this.path, s = new Rd(this.manager);
			s.setPriority(this.priority), s.setCache(this.cache), s.setPath(this.path), s.setResponseType(`arraybuffer`), s.setRequestHeader(this.requestHeader), s.setWithCredentials(this.withCredentials), s.load(e, function(n) {
				try {
					t(a.parse(n, o));
				} catch (t) {
					r ? r(t) : console.error(t), a.manager.itemError(e);
				}
			}, n, r);
		}
		parse(e, t) {
			this.group = new sa(), this.materials = [], this.meshes = [], this.readFile(e, t);
			for (let e = 0; e < this.meshes.length; e++) this.group.add(this.meshes[e]);
			return this.group;
		}
		readFile(e, t) {
			let r = new h$1(new DataView(e), 0, this.debugMessage);
			if (r.id === _$1 || r.id === v$1 || r.id === g$1) {
				let e = r.readChunk();
				for (; e;) {
					if (e.id === y$1) {
						let t = e.readDWord();
						this.debugMessage(`3DS file version: ` + t);
					} else e.id === E$1 ? this.readMeshData(e, t) : this.debugMessage(`Unknown main chunk: ` + e.hexId);
					e = r.readChunk();
				}
			}
			this.debugMessage(`Parsed ` + this.meshes.length + ` meshes`);
		}
		readMeshData(e, t) {
			let n = e.readChunk();
			for (; n;) {
				if (n.id === D$1) {
					let e = +n.readDWord();
					this.debugMessage(`Mesh Version: ` + e);
				} else if (n.id === O) {
					let e = n.readFloat();
					this.debugMessage(`Master scale: ` + e), this.group.scale.set(e, e, e);
				} else n.id === J ? (this.debugMessage(`Named Object`), this.readNamedObject(n)) : n.id === k ? (this.debugMessage(`Material`), this.readMaterialEntry(n, t)) : this.debugMessage(`Unknown MDATA chunk: ` + n.hexId);
				n = e.readChunk();
			}
		}
		readNamedObject(e) {
			let t = e.readString(), n = e.readChunk();
			for (; n;) {
				if (n.id === Y) {
					let e = this.readMesh(n);
					e.name = t, this.meshes.push(e);
				} else this.debugMessage(`Unknown named object chunk: ` + n.hexId);
				n = e.readChunk();
			}
		}
		readMaterialEntry(t, n) {
			let i = t.readChunk(), a = new Ju();
			for (; i;) {
				if (i.id === A$1) a.name = i.readString(), this.debugMessage(`   Name: ` + a.name);
				else if (i.id === L) this.debugMessage(`   Wireframe`), a.wireframe = !0;
				else if (i.id === R) {
					let e = i.readByte();
					a.wireframeLinewidth = e, this.debugMessage(`   Wireframe Thickness: ` + e);
				} else if (i.id === F) a.side = 2, this.debugMessage(`   DoubleSided`);
				else if (i.id === I) this.debugMessage(`   Additive Blending`), a.blending = 2;
				else if (i.id === M) this.debugMessage(`   Diffuse Color`), a.color = this.readColor(i);
				else if (i.id === ee) this.debugMessage(`   Specular Color`), a.specular = this.readColor(i);
				else if (i.id === j) this.debugMessage(`   Ambient color`), a.color = this.readColor(i);
				else if (i.id === N) {
					let e = this.readPercentage(i);
					a.shininess = e * 100, this.debugMessage(`   Shininess : ` + e);
				} else if (i.id === P) {
					let e = this.readPercentage(i);
					a.opacity = 1 - e, this.debugMessage(`  Transparency : ` + e), a.transparent = a.opacity < 1;
				} else i.id === z$1 ? (this.debugMessage(`   ColorMap`), a.map = this.readMap(i, n), a.map.colorSpace = Sn) : i.id === V$1 ? (this.debugMessage(`   BumpMap`), a.bumpMap = this.readMap(i, n)) : i.id === B$2 ? (this.debugMessage(`   OpacityMap`), a.alphaMap = this.readMap(i, n)) : i.id === H$1 ? (this.debugMessage(`   SpecularMap`), a.specularMap = this.readMap(i, n)) : this.debugMessage(`   Unknown material chunk: ` + i.hexId);
				i = t.readChunk();
			}
			a.map !== null && a.color.setRGB(1, 1, 1), this.materials[a.name] = a;
		}
		readMesh(e) {
			let n = e.readChunk(), r = new J$3(), o = new ms(r, new Ju());
			for (o.name = `mesh`; n;) {
				if (n.id === X) {
					let e = n.readWord();
					this.debugMessage(`   Vertex: ` + e);
					let t = [];
					for (let r = 0; r < e; r++) t.push(n.readFloat()), t.push(n.readFloat()), t.push(n.readFloat());
					r.setAttribute(`position`, new K$2(t, 3));
				} else if (n.id === Z) this.readFaceArray(n, o);
				else if (n.id === $) {
					let e = n.readWord();
					this.debugMessage(`   UV: ` + e);
					let t = [];
					for (let r = 0; r < e; r++) t.push(n.readFloat()), t.push(n.readFloat());
					r.setAttribute(`uv`, new K$2(t, 2));
				} else if (n.id === te) {
					this.debugMessage(`   Transformation Matrix (TODO)`);
					let e = [];
					for (let t = 0; t < 12; t++) e[t] = n.readFloat();
					let t = new V$5();
					t.elements[0] = e[0], t.elements[1] = e[6], t.elements[2] = e[3], t.elements[3] = e[9], t.elements[4] = e[2], t.elements[5] = e[8], t.elements[6] = e[5], t.elements[7] = e[11], t.elements[8] = e[1], t.elements[9] = e[7], t.elements[10] = e[4], t.elements[11] = e[10], t.elements[12] = 0, t.elements[13] = 0, t.elements[14] = 0, t.elements[15] = 1, t.transpose();
					let i = new V$5();
					i.copy(t).invert(), r.applyMatrix4(i), t.decompose(o.position, o.quaternion, o.scale);
				} else this.debugMessage(`   Unknown mesh chunk: ` + n.hexId);
				n = e.readChunk();
			}
			return r.computeVertexNormals(), o;
		}
		readFaceArray(e, t) {
			let n = e.readWord();
			this.debugMessage(`   Faces: ` + n);
			let r = [];
			for (let t = 0; t < n; ++t) r.push(e.readWord(), e.readWord(), e.readWord()), e.readWord();
			t.geometry.setIndex(r);
			let i = 0, a = 0;
			for (; !e.endOfChunk;) {
				let n = e.readChunk();
				if (n.id === Q) {
					this.debugMessage(`      Material Group`);
					let e = this.readMaterialGroup(n), r = e.index.length * 3;
					t.geometry.addGroup(a, r, i), a += r, i++;
					let o = this.materials[e.name];
					Array.isArray(t.material) === !1 && (t.material = []), o !== void 0 && t.material.push(o);
				} else this.debugMessage(`      Unknown face array chunk: ` + n.hexId);
			}
			t.material.length === 1 && (t.material = t.material[0]);
		}
		readMap(e, t) {
			let n = e.readChunk(), r = {}, i = new Gd(this.manager);
			for (i.setPriority(this.priority), i.setCache(this.cache), i.setPath(this.resourcePath || t).setCrossOrigin(this.crossOrigin); n;) {
				if (n.id === U) {
					let e = n.readString();
					r = i.load(e), this.debugMessage(`      File: ` + t + e);
				} else n.id === K ? (r.offset.x = n.readFloat(), this.debugMessage(`      OffsetX: ` + r.offset.x)) : n.id === q ? (r.offset.y = n.readFloat(), this.debugMessage(`      OffsetY: ` + r.offset.y)) : n.id === W ? (r.repeat.x = n.readFloat(), this.debugMessage(`      RepeatX: ` + r.repeat.x)) : n.id === G ? (r.repeat.y = n.readFloat(), this.debugMessage(`      RepeatY: ` + r.repeat.y)) : this.debugMessage(`      Unknown map chunk: ` + n.hexId);
				n = e.readChunk();
			}
			return r;
		}
		readMaterialGroup(e) {
			let t = e.readString(), n = e.readWord();
			this.debugMessage(`         Name: ` + t), this.debugMessage(`         Faces: ` + n);
			let r = [];
			for (let t = 0; t < n; ++t) r.push(e.readWord());
			return {
				name: t,
				index: r
			};
		}
		readColor(e) {
			let t = e.readChunk(), r = new U$3();
			if (t.id === x || t.id === S) {
				let e = t.readByte(), n = t.readByte(), i = t.readByte();
				r.setRGB(e / 255, n / 255, i / 255, Sn), this.debugMessage(`      Color: ` + r.r + `, ` + r.g + `, ` + r.b);
			} else if (t.id === b$1 || t.id === C$1) {
				let e = t.readFloat(), n = t.readFloat(), i = t.readFloat();
				r.setRGB(e, n, i, Sn), this.debugMessage(`      Color: ` + r.r + `, ` + r.g + `, ` + r.b);
			} else this.debugMessage(`      Unknown color chunk: ` + t.hexId);
			return r;
		}
		readPercentage(e) {
			let t = e.readChunk();
			switch (t.id) {
				case w: return t.readShort() / 100;
				case T: return t.readFloat();
				default: return this.debugMessage(`      Unknown percentage chunk: ` + t.hexId), 0;
			}
		}
		debugMessage(e) {
			this.debug && console.log(e);
		}
	};
	var h$1 = class h$1 {
		constructor(e, t, n) {
			this.data = e, this.offset = t, this.position = t, this.debugMessage = n, this.debugMessage instanceof Function && (this.debugMessage = function() {}), this.id = this.readWord(), this.size = this.readDWord(), this.end = this.offset + this.size, this.end > e.byteLength && this.debugMessage(`Bad chunk size for chunk at ` + t);
		}
		readChunk() {
			if (this.endOfChunk) return null;
			try {
				let e = new h$1(this.data, this.position, this.debugMessage);
				return this.position += e.size, e;
			} catch {
				return this.debugMessage(`Unable to read chunk at ` + this.position), null;
			}
		}
		get hexId() {
			return this.id.toString(16);
		}
		get endOfChunk() {
			return this.position >= this.end;
		}
		readByte() {
			let e = this.data.getUint8(this.position, !0);
			return this.position += 1, e;
		}
		readFloat() {
			try {
				let e = this.data.getFloat32(this.position, !0);
				return this.position += 4, e;
			} catch (e) {
				return this.debugMessage(e + ` ` + this.position + ` ` + this.data.byteLength), 0;
			}
		}
		readInt() {
			let e = this.data.getInt32(this.position, !0);
			return this.position += 4, e;
		}
		readShort() {
			let e = this.data.getInt16(this.position, !0);
			return this.position += 2, e;
		}
		readDWord() {
			let e = this.data.getUint32(this.position, !0);
			return this.position += 4, e;
		}
		readWord() {
			let e = this.data.getUint16(this.position, !0);
			return this.position += 2, e;
		}
		readString() {
			let e = ``, t = this.readByte();
			for (; t;) e += String.fromCharCode(t), t = this.readByte();
			return e;
		}
	};
	var g$1 = 19789;
	var _$1 = 15786;
	var v$1 = 49725;
	var y$1 = 2;
	var b$1 = 16;
	var x = 17;
	var S = 18;
	var C$1 = 19;
	var w = 48;
	var T = 49;
	var E$1 = 15677;
	var D$1 = 15678;
	var O = 256;
	var k = 45055;
	var A$1 = 40960;
	var j = 40976;
	var M = 40992;
	var ee = 41008;
	var N = 41024;
	var P = 41040;
	var F = 41089;
	var I = 41091;
	var L = 41093;
	var R = 41095;
	var z$1 = 41472;
	var B$2 = 41488;
	var V$1 = 41520;
	var H$1 = 41476;
	var U = 41728;
	var W = 41812;
	var G = 41814;
	var K = 41816;
	var q = 41818;
	var J = 16384;
	var Y = 16640;
	var X = 16656;
	var Z = 16672;
	var Q = 16688;
	var $ = 16704;
	var te = 16736;
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/usd/USDAParser.js
	var e$1 = /^def\s+(?:(\w+)\s+)?"?([^"]+)"?$/;
	var t$1 = /^string\s+(\w+)$/;
	var n$1 = /^(?:uniform\s+)?(\w+(?:\[\])?)\s+(.+)$/;
	var r$1 = Symbol(`valueMetadata`);
	var i$1 = {
		Attribute: 1,
		Prim: 6,
		Relationship: 8
	};
	var a$1 = class {
		parseText(e) {
			e = this._preprocess(e);
			let t = Object.create(null), n = e.split(`
`), i = null, a = t, o = [t];
			for (let e of n) if (e.includes(`=`)) {
				let t = this._findAssignmentOperator(e);
				if (t === -1) {
					i = e.trim();
					continue;
				}
				let n = e.slice(0, t).trim(), s = e.slice(t + 1).trim();
				if (s.endsWith(`{`)) {
					let e = Object.create(null);
					o.push(e), a[n] = e, a = e;
				} else if (s.endsWith(`(`)) {
					let e = s.slice(0, -1).trim();
					a[n] = e;
					let t = Object.create(null);
					a[r$1] === void 0 && (a[r$1] = Object.create(null)), a[r$1][n] = t, o.push(t), a = t;
				} else a[n] = s;
			} else if (e.includes(`:`) && !e.includes(`=`)) {
				let t = e.indexOf(`:`), n = e.slice(0, t).trim(), r = e.slice(t + 1).trim();
				/^-?[\d.]+$/.test(n) && (a[n] = r);
			} else if (e.endsWith(`{`)) {
				i = e.slice(0, -1).trim() || i;
				let t = a[i] || Object.create(null);
				o.push(t), a[i] = t, a = t;
			} else if (e.endsWith(`}`)) {
				if (o.pop(), o.length === 0) continue;
				a = o[o.length - 1];
			} else if (e.endsWith(`(`)) {
				let t = Object.create(null);
				o.push(t), i = e.split(`(`)[0].trim() || i, a[i] = t, a = t;
			} else e.endsWith(`)`) ? (o.pop(), a = o[o.length - 1]) : e.trim() && (i = e.trim());
			return t;
		}
		_preprocess(e) {
			e = this._stripBlockComments(e), e = this._collapseTripleQuotedStrings(e);
			let t = e.split(`
`), n = [], r = !1, i = 0, a = 0, o = ``;
			for (let e = 0; e < t.length; e++) {
				let s = t[e];
				s = this._stripInlineComment(s);
				let c = s.trim();
				if (r) {
					o += ` ` + c;
					for (let e of c) e === `[` ? i++ : e === `]` ? i-- : e === `(` && i > 0 ? a++ : e === `)` && i > 0 && a--;
					i === 0 && a === 0 && (n.push(o), o = ``, r = !1);
				} else {
					if (c.includes(`=`)) {
						let e = this._findAssignmentOperator(c);
						if (e !== -1) {
							let t = c.slice(e + 1).trim(), n = 0, s = 0;
							for (let e of t) e === `[` ? n++ : e === `]` && s++;
							if (n > s) {
								r = !0, i = n - s, a = 0, o = c;
								continue;
							}
						}
					}
					n.push(c);
				}
			}
			return n.join(`
`);
		}
		_stripBlockComments(e) {
			let t = /\/\*|"""|'''|["']/g, n = ``, r = 0;
			for (; r < e.length;) {
				t.lastIndex = r;
				let i = t.exec(e);
				if (i === null) {
					n += e.slice(r);
					break;
				}
				let a = i.index, o = i[0];
				if (o === `/*`) {
					n += e.slice(r, a);
					let t = e.indexOf(`*/`, a + 2);
					r = t === -1 ? e.length : t + 2;
				} else {
					let t = this._findStringEnd(e, a, o);
					n += e.slice(r, t), r = t;
				}
			}
			return n;
		}
		_findStringEnd(e, t, n) {
			if (n.length === 3) {
				let r = e.indexOf(n, t + 3);
				return r === -1 ? e.length : r + 3;
			}
			for (let r = t + 1; r < e.length; r++) {
				let t = e[r];
				if (t === `\\`) r++;
				else if (t === n) return r + 1;
				else if (t === `
`) return r;
			}
			return e.length;
		}
		_collapseTripleQuotedStrings(e) {
			let t = /'''|"""/g, n = ``, r = 0;
			for (; r < e.length;) {
				t.lastIndex = r;
				let i = t.exec(e);
				if (i === null) {
					n += e.slice(r);
					break;
				}
				let a = i.index, o = i[0];
				n += e.slice(r, a);
				let s = e.indexOf(o, a + 3), c = e.slice(a + 3, s === -1 ? e.length : s);
				if (n += o + c.replace(/\r/g, ``).replace(/\n/g, `\\n`), s === -1) break;
				n += o, r = s + 3;
			}
			return n;
		}
		_stripInlineComment(e) {
			if (e.trim().startsWith(`#usda`)) return e;
			let t = !1, n = null, r = !1;
			for (let i = 0; i < e.length; i++) {
				let a = e[i];
				if (r) r = !1;
				else if (a === `\\`) r = !0;
				else if (!t && (a === `"` || a === `'`)) t = !0, n = a;
				else if (t && a === n) t = !1, n = null;
				else if (!t && a === `#`) return e.slice(0, i).trimEnd();
			}
			return e;
		}
		_findAssignmentOperator(e) {
			let t = !1, n = null, r = !1;
			for (let i = 0; i < e.length; i++) {
				let a = e[i];
				if (r) r = !1;
				else if (a === `\\`) r = !0;
				else if (!t && (a === `"` || a === `'`)) t = !0, n = a;
				else if (t && a === n) t = !1, n = null;
				else if (!t && a === `=`) return i;
			}
			return -1;
		}
		parseData(t) {
			let n = this.parseText(t), r = {}, a = {};
			if (`#usda 1.0` in n) {
				let e = n[`#usda 1.0`];
				e.upAxis && (a.upAxis = e.upAxis.replace(/"/g, ``)), e.defaultPrim && (a.defaultPrim = e.defaultPrim.replace(/"/g, ``)), e.metersPerUnit !== void 0 && (a.metersPerUnit = parseFloat(e.metersPerUnit)), e.framesPerSecond !== void 0 && (a.framesPerSecond = parseFloat(e.framesPerSecond)), e.timeCodesPerSecond !== void 0 && (a.timeCodesPerSecond = parseFloat(e.timeCodesPerSecond));
			}
			r[`/`] = {
				specType: i$1.Prim,
				fields: a
			};
			let o = (t, n) => {
				let a = [];
				for (let s in t) {
					if (s === `#usda 1.0` || s === `variants`) continue;
					let c = s.match(e$1);
					if (c) {
						let e = c[1] || ``, l = c[2], u = n === `/` ? `/` + l : n + `/` + l;
						a.push(l);
						let d = { typeName: e }, f = t[s];
						this._extractPrimData(f, u, d, r, i$1), r[u] = {
							specType: i$1.Prim,
							fields: d
						}, o(f, u);
					}
				}
				a.length > 0 && r[n] && (r[n].fields.primChildren = a);
			};
			return o(n, `/`), this._inferSkelElementSize(r), { specsByPath: r };
		}
		_inferSkelElementSize(e) {
			for (let t in e) {
				let n = e[t];
				if (n.specType !== i$1.Prim || n.fields.typeName !== `Mesh`) continue;
				let r = e[t + `.points`];
				if (!r || !r.fields.default) continue;
				let a = r.fields.default.length / 3;
				a !== 0 && (this._inferElementSize(e[t + `.primvars:skel:jointIndices`], a), this._inferElementSize(e[t + `.primvars:skel:jointWeights`], a));
			}
		}
		_inferElementSize(e, t) {
			if (!e || e.fields.elementSize !== void 0 || !e.fields.default) return;
			let n = e.fields.default.length;
			n > 0 && n % t === 0 && (e.fields.elementSize = n / t);
		}
		_extractPrimData(e, i, a, o, s) {
			if (e && typeof e == `object`) for (let c in e) {
				if (c.startsWith(`def `)) continue;
				if (c === `prepend references`) {
					a.references = [e[c]];
					continue;
				}
				if (c === `payload`) {
					a.payload = e[c];
					continue;
				}
				if (c === `variants`) {
					let n = {}, r = e[c];
					for (let e in r) {
						let i = e.match(t$1);
						if (i) {
							let t = i[1];
							n[t] = r[e].replace(/"/g, ``);
						}
					}
					Object.keys(n).length > 0 && (a.variantSelection = n);
					continue;
				}
				if (c.startsWith(`rel `)) {
					let t = c.slice(4), n = i + `.` + t, a = e[c].replace(/[<>]/g, ``), l = e[r$1]?.[c], u = { targetPaths: [a] };
					typeof l?.bindMaterialAs == `string` && (u.bindMaterialAs = this._parseString(l.bindMaterialAs.trim())), o[n] = {
						specType: s.Relationship,
						fields: u
					};
					continue;
				}
				if (c.includes(`xformOpOrder`)) {
					a.xformOpOrder = e[c].replace(/[\[\]]/g, ``).split(`,`).map((e) => e.trim().replace(/"/g, ``));
					continue;
				}
				let l = c.match(n$1);
				if (l) {
					let t = l[1], n = l[2], r = e[c];
					if (n.endsWith(`.connect`)) {
						if (typeof r != `string`) continue;
						let e = n.slice(0, -8), a = i + `.` + e, c = r.trim();
						c.startsWith(`<`) && (c = c.slice(1)), c.endsWith(`>`) && (c = c.slice(0, -1)), o[a] || (o[a] = {
							specType: s.Attribute,
							fields: { typeName: t }
						}), o[a].fields.connectionPaths = [c];
						continue;
					}
					if (n.endsWith(`.timeSamples`) && typeof r == `object`) {
						let e = n.slice(0, -12), a = i + `.` + e, c = [], l = [];
						for (let e in r) {
							let n = parseFloat(e);
							isNaN(n) || (c.push(n), l.push(this._parseAttributeValue(t, r[e])));
						}
						let u = c.map((e, t) => ({
							t: e,
							v: l[t]
						})).sort((e, t) => e.t - t.t);
						o[a] = {
							specType: s.Attribute,
							fields: {
								timeSamples: {
									times: u.map((e) => e.t),
									values: u.map((e) => e.v)
								},
								typeName: t
							}
						};
					} else if (typeof r != `object`) {
						let e = this._parseAttributeValue(t, r), a = i + `.` + n;
						o[a] ? (o[a].fields.default = e, o[a].fields.typeName = t) : o[a] = {
							specType: s.Attribute,
							fields: {
								default: e,
								typeName: t
							}
						};
					}
				}
			}
		}
		_parseAttributeValue(e, t) {
			if (t == null || t === `None` || typeof t == `object`) return;
			let n = String(t).trim();
			if (e.endsWith(`[]`)) {
				let t;
				try {
					let e = n.replace(/\(/g, `[`).replace(/\)/g, `]`);
					e.endsWith(`,`) && (e = e.slice(0, -1));
					let r = JSON.parse(e);
					t = Array.isArray(r) && Array.isArray(r[0]) ? r.flat() : r;
				} catch {
					t = n.replace(/[\[\]]/g, ``).split(`,`).map((e) => {
						let t = e.trim(), n = parseFloat(t);
						return isNaN(n) ? t.replace(/"/g, ``) : n;
					});
				}
				if (e.startsWith(`quat`)) for (let e = 0; e < t.length; e += 4) {
					let n = t[e];
					t[e] = t[e + 1], t[e + 1] = t[e + 2], t[e + 2] = t[e + 3], t[e + 3] = n;
				}
				return t;
			}
			if (e.includes(`3`) || e.includes(`2`) || e.includes(`4`)) return n.replace(/[()]/g, ``).split(`,`).map((e) => parseFloat(e.trim()));
			if (e.startsWith(`quat`)) {
				let e = n.replace(/[()]/g, ``).split(`,`).map((e) => parseFloat(e.trim()));
				return [
					e[1],
					e[2],
					e[3],
					e[0]
				];
			}
			return e.includes(`matrix`) ? n.replace(/[()]/g, ``).split(`,`).map((e) => parseFloat(e.trim())) : e === `float` || e === `double` || e === `int` ? parseFloat(n) : e === `string` || e === `token` ? this._parseString(n) : e === `asset` ? n.replace(/@/g, ``).replace(/"/g, ``) : this._parseString(n);
		}
		_parseString(e) {
			(e.startsWith(`"`) && e.endsWith(`"`) || e.startsWith(`'`) && e.endsWith(`'`)) && (e = e.slice(1, -1));
			let t = ``, n = 0;
			for (; n < e.length;) if (e[n] === `\\` && n + 1 < e.length) {
				let r = e[n + 1];
				switch (r) {
					case `n`:
						t += `
`;
						break;
					case `t`:
						t += `	`;
						break;
					case `r`:
						t += `\r`;
						break;
					case `\\`:
						t += `\\`;
						break;
					case `"`:
						t += `"`;
						break;
					case `'`:
						t += `'`;
						break;
					default: t += r;
				}
				n += 2;
			} else t += e[n], n++;
			return t;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/usd/USDCParser.js
	var e = new TextDecoder();
	var t = /* @__PURE__ */ new Float32Array(32);
	for (let e = 0; e < 32; e++) t[e] = 2 ** (e - 15);
	var n = 2 ** -14;
	var r = {
		Invalid: 0,
		Bool: 1,
		UChar: 2,
		Int: 3,
		UInt: 4,
		Int64: 5,
		UInt64: 6,
		Half: 7,
		Float: 8,
		Double: 9,
		String: 10,
		Token: 11,
		AssetPath: 12,
		Matrix2d: 13,
		Matrix3d: 14,
		Matrix4d: 15,
		Quatd: 16,
		Quatf: 17,
		Quath: 18,
		Vec2d: 19,
		Vec2f: 20,
		Vec2h: 21,
		Vec2i: 22,
		Vec3d: 23,
		Vec3f: 24,
		Vec3h: 25,
		Vec3i: 26,
		Vec4d: 27,
		Vec4f: 28,
		Vec4h: 29,
		Vec4i: 30,
		Dictionary: 31,
		TokenListOp: 32,
		StringListOp: 33,
		PathListOp: 34,
		ReferenceListOp: 35,
		IntListOp: 36,
		Int64ListOp: 37,
		UIntListOp: 38,
		UInt64ListOp: 39,
		PathVector: 40,
		TokenVector: 41,
		Specifier: 42,
		Permission: 43,
		Variability: 44,
		VariantSelectionMap: 45,
		TimeSamples: 46,
		Payload: 47,
		DoubleVector: 48,
		LayerOffsetVector: 49,
		StringVector: 50,
		ValueBlock: 51,
		Value: 52,
		UnregisteredValue: 53,
		UnregisteredValueListOp: 54,
		PayloadListOp: 55,
		TimeCode: 56,
		PathExpression: 57,
		Relocates: 58,
		Spline: 59,
		AnimationBlock: 60
	};
	function i(e, t, n, r, i, a) {
		for (; t < n;) {
			let o = e[t++];
			if (t > n) break;
			let s = o >> 4;
			if (s === 15) {
				let r;
				do {
					if (t >= n) break;
					r = e[t++], s += r;
				} while (r === 255 && t < n);
			}
			if (s > 0) {
				t + s > n && (s = n - t);
				for (let n = 0; n < s && !(i >= a); n++) r[i++] = e[t++];
			}
			if (t >= n || t + 2 > n) break;
			let c = e[t++] | e[t++] << 8;
			if (c === 0) break;
			let l = (o & 15) + 4;
			if (l === 19) {
				let r;
				do {
					if (t >= n) break;
					r = e[t++], l += r;
				} while (r === 255 && t < n);
			}
			let u = i - c;
			if (u < 0) break;
			for (let e = 0; e < l && !(i >= a); e++) r[i++] = r[u + e];
		}
		return i;
	}
	function a(e, t) {
		let n = new Uint8Array(t), r = e[0];
		if (r === 0) return i(e, 1, e.length, n, 0, t), n;
		{
			let a = 1, o = [];
			for (let t = 0; t < r; t++) {
				let t = (e[a] | e[a + 1] << 8 | e[a + 2] << 16 | e[a + 3] << 24) >>> 0;
				o.push(t), a += 4;
			}
			let s = a, c = 0;
			for (let a = 0; a < r; a++) {
				let r = o[a], l = Math.min(65536, t - c);
				i(e, s, s + r, n, c, c + l), s += r, c += l;
			}
			return n;
		}
	}
	function o(e, t) {
		let n = t * 4 + (t * 2 + 7 >> 3) + 4;
		return s$1(a(new Uint8Array(e), n), t);
	}
	function s$1(e, t) {
		let n = new DataView(e.buffer, e.byteOffset, e.byteLength), r = 0, i = n.getInt32(r, !0);
		r += 4;
		let a = t * 2 + 7 >> 3, o = r, s = r + a, c = new Int32Array(t), l = 0, u = o, d = s;
		for (let r = 0; r < t;) {
			let a = e[u++];
			for (let e = 0; e < 4 && r < t; e++, r++) {
				let t = a >> e * 2 & 3, o = 0;
				switch (t) {
					case 0:
						o = i;
						break;
					case 1:
						o = n.getInt8(d), d += 1;
						break;
					case 2:
						o = n.getInt16(d, !0), d += 2;
						break;
					case 3: o = n.getInt32(d, !0), d += 4;
				}
				l += o, c[r] = l;
			}
		}
		return c;
	}
	var c = class {
		constructor(e) {
			this.buffer = e, this.view = new DataView(e), this.offset = 0;
		}
		seek(e) {
			this.offset = e;
		}
		tell() {
			return this.offset;
		}
		readUint8() {
			let e = this.view.getUint8(this.offset);
			return this.offset += 1, e;
		}
		readInt8() {
			let e = this.view.getInt8(this.offset);
			return this.offset += 1, e;
		}
		readUint16() {
			let e = this.view.getUint16(this.offset, !0);
			return this.offset += 2, e;
		}
		readInt16() {
			let e = this.view.getInt16(this.offset, !0);
			return this.offset += 2, e;
		}
		readUint32() {
			let e = this.view.getUint32(this.offset, !0);
			return this.offset += 4, e;
		}
		readInt32() {
			let e = this.view.getInt32(this.offset, !0);
			return this.offset += 4, e;
		}
		readUint64() {
			let e = this.view.getUint32(this.offset, !0), t = this.view.getUint32(this.offset + 4, !0);
			return this.offset += 8, t * 4294967296 + e;
		}
		readInt64() {
			let e = this.view.getUint32(this.offset, !0), t = this.view.getInt32(this.offset + 4, !0);
			return this.offset += 8, t * 4294967296 + e;
		}
		readFloat32() {
			let e = this.view.getFloat32(this.offset, !0);
			return this.offset += 4, e;
		}
		readFloat64() {
			let e = this.view.getFloat64(this.offset, !0);
			return this.offset += 8, e;
		}
		readBytes(e) {
			let t = new Uint8Array(this.buffer, this.offset, e);
			return this.offset += e, t;
		}
		readString(t) {
			let n = this.readBytes(t), r = 0;
			for (; r < t && n[r] !== 0;) r++;
			return e.decode(n.subarray(0, r));
		}
	};
	var l = class {
		constructor(e, t) {
			this.lo = e, this.hi = t;
		}
		get isArray() {
			return !!(this.hi & 2147483648);
		}
		get isInlined() {
			return !!(this.hi & 1073741824);
		}
		get isCompressed() {
			return !!(this.hi & 536870912);
		}
		get typeEnum() {
			return this.hi >> 16 & 255;
		}
		get payload() {
			return this.lo + (this.hi & 65535) * 4294967296;
		}
		getInlinedValue() {
			return this.lo;
		}
	};
	var u = class {
		parseData(e) {
			this.buffer = e instanceof ArrayBuffer ? e : e.buffer, this.reader = new c(this.buffer), this.version = {
				major: 0,
				minor: 0,
				patch: 0
			}, this._conversionBuffer = /* @__PURE__ */ new ArrayBuffer(4), this._conversionView = new DataView(this._conversionBuffer), this._readBootstrap(), this._readTOC(), this._readTokens(), this._readStrings(), this._readFields(), this._readFieldSets(), this._readPaths(), this._readSpecs(), this.specsByPath = {};
			for (let e of this.specs) {
				let t = this.paths[e.pathIndex];
				if (!t) continue;
				let n = this._getFieldsForSpec(e);
				this.specsByPath[t] = {
					specType: e.specType,
					fields: n
				};
			}
			return { specsByPath: this.specsByPath };
		}
		_readBootstrap() {
			let e = this.reader;
			if (e.seek(0), e.readString(8) !== `PXR-USDC`) throw Error(`THREE.USDCParser: Not a valid USDC file.`);
			this.version.major = e.readUint8(), this.version.minor = e.readUint8(), this.version.patch = e.readUint8(), e.readBytes(5), this.tocOffset = e.readUint64();
		}
		_readTOC() {
			let e = this.reader;
			e.seek(this.tocOffset);
			let t = e.readUint64();
			this.sections = {};
			for (let n = 0; n < t; n++) {
				let t = e.readString(16), n = e.readUint64(), r = e.readUint64();
				this.sections[t] = {
					start: n,
					size: r
				};
			}
		}
		_readTokens() {
			let t = this.sections.TOKENS;
			if (!t) return;
			let n = this.reader;
			n.seek(t.start);
			let r = n.readUint64();
			if (this.tokens = [], this.version.major === 0 && this.version.minor < 4) {
				let t = n.readUint64(), i = n.readBytes(t), a = 0;
				for (let t = 0; t < r; t++) {
					let t = a;
					for (; t < i.length && i[t] !== 0;) t++;
					this.tokens.push(e.decode(i.subarray(a, t))), a = t + 1;
				}
			} else {
				let t = n.readUint64(), i = n.readUint64(), o = a(n.readBytes(i), t), s = 0;
				for (let t = 0; t < r; t++) {
					let t = s;
					for (; t < o.length && o[t] !== 0;) t++;
					this.tokens.push(e.decode(o.subarray(s, t))), s = t + 1;
				}
			}
		}
		_readStrings() {
			let e = this.sections.STRINGS;
			if (!e) {
				this.strings = [];
				return;
			}
			let t = this.reader;
			t.seek(e.start);
			let n = t.readUint64();
			this.strings = [];
			for (let e = 0; e < n; e++) this.strings.push(t.readUint32());
		}
		_readFields() {
			let e = this.sections.FIELDS;
			if (!e) return;
			let t = this.reader;
			if (t.seek(e.start), this.fields = [], this.version.major === 0 && this.version.minor < 4) {
				let n = Math.floor(e.size / 12);
				for (let e = 0; e < n; e++) {
					let e = t.readUint32(), n = t.readUint32(), r = t.readUint32();
					this.fields.push({
						tokenIndex: e,
						valueRep: new l(n, r)
					});
				}
			} else {
				let e = t.readUint64(), n = t.readUint64(), r = t.readBytes(n), i = o(r.buffer.slice(r.byteOffset, r.byteOffset + n), e), s = t.readUint64(), c = a(t.readBytes(s), e * 8), u = new DataView(c.buffer, c.byteOffset, c.byteLength);
				for (let t = 0; t < e; t++) {
					let e = u.getUint32(t * 8, !0), n = u.getUint32(t * 8 + 4, !0);
					this.fields.push({
						tokenIndex: i[t],
						valueRep: new l(e, n)
					});
				}
			}
		}
		_readFieldSets() {
			let e = this.sections.FIELDSETS;
			if (!e) return;
			let t = this.reader;
			if (t.seek(e.start), this.fieldSets = [], this.version.major === 0 && this.version.minor < 4) {
				let n = Math.floor(e.size / 4);
				for (let e = 0; e < n; e++) this.fieldSets.push(t.readUint32());
			} else {
				let e = t.readUint64(), n = t.readUint64(), r = t.readBytes(n), i = o(r.buffer.slice(r.byteOffset, r.byteOffset + n), e);
				for (let t = 0; t < e; t++) this.fieldSets.push(i[t]);
			}
		}
		_readPaths() {
			let e = this.sections.PATHS;
			if (!e) return;
			let t = this.reader;
			t.seek(e.start);
			let n = t.readUint64();
			if (this.paths = Array(n).fill(``), this.version.major === 0 && this.version.minor < 4) this._readPathsRecursive(``);
			else {
				t.readUint64();
				let e = t.readUint64(), r = t.readBytes(e), i = o(r.buffer.slice(r.byteOffset, r.byteOffset + e), n), a = t.readUint64(), s = t.readBytes(a), c = o(s.buffer.slice(s.byteOffset, s.byteOffset + a), n), l = t.readUint64(), u = t.readBytes(l), d = o(u.buffer.slice(u.byteOffset, u.byteOffset + l), n);
				this._buildPathsFromCompressed(i, c, d);
			}
		}
		_readPathsRecursive(e, t = 0) {
			let n = this.reader;
			if (t > 1e3) return;
			let r = n.readUint32(), i = n.readUint32(), a = n.readUint8(), o = !!(a & 1), s = !!(a & 2), c = !!(a & 4), l;
			if (e === ``) l = `/`;
			else {
				let t = this.tokens[i] || ``;
				l = c ? e + `.` + t : e === `/` ? `/` + t : e + `/` + t;
			}
			if (this.paths[r] = l, o && s) {
				let r = n.readUint64();
				this._readPathsRecursive(l, t + 1), n.seek(r), this._readPathsRecursive(e, t + 1);
			} else o ? this._readPathsRecursive(l, t + 1) : s && this._readPathsRecursive(e, t + 1);
		}
		_buildPathsFromCompressed(e, t, n) {
			let r = (i, a) => {
				let o = i;
				for (; o < e.length;) {
					let i = o++, s = e[i], c = t[i], l = n[i], u;
					if (a === ``) u = `/`, a = u;
					else {
						let e = this.tokens[Math.abs(c)] || ``;
						u = c < 0 ? a + `.` + e : a === `/` ? `/` + e : a + `/` + e;
					}
					this.paths[s] = u;
					let d = l > 0 || l === -1, f = l >= 0;
					if (d) {
						if (f) {
							let e = i + l;
							r(e, a);
						}
						a = u;
					} else if (!f) break;
				}
			};
			r(0, ``);
		}
		_readSpecs() {
			let e = this.sections.SPECS;
			if (!e) return;
			let t = this.reader;
			if (t.seek(e.start), this.specs = [], this.version.major === 0 && this.version.minor < 4) {
				let n = this.version.minor === 0 && this.version.patch === 1 ? 16 : 12, r = Math.floor(e.size / n);
				for (let e = 0; e < r; e++) {
					let e = t.readUint32(), r = t.readUint32(), i = t.readUint32();
					n === 16 && t.readUint32(), this.specs.push({
						pathIndex: e,
						fieldSetIndex: r,
						specType: i
					});
				}
			} else {
				let e = t.readUint64(), n = t.readUint64(), r = t.readBytes(n), i = o(r.buffer.slice(r.byteOffset, r.byteOffset + n), e), a = t.readUint64(), s = t.readBytes(a), c = o(s.buffer.slice(s.byteOffset, s.byteOffset + a), e), l = t.readUint64(), u = t.readBytes(l), d = o(u.buffer.slice(u.byteOffset, u.byteOffset + l), e);
				for (let t = 0; t < e; t++) this.specs.push({
					pathIndex: i[t],
					fieldSetIndex: c[t],
					specType: d[t]
				});
			}
		}
		_readValue(e) {
			let t = e.typeEnum, n = e.isArray, i = e.isInlined;
			if (t === r.TimeSamples) return this._readTimeSamples(e);
			if (i) return this._readInlinedValue(e);
			let a = e.payload;
			if (a === 0 && n) return [];
			if (a < 0 || a >= this.buffer.byteLength) throw RangeError(`USDCParser: Invalid payload offset ` + a + ` for type ` + t + `.`);
			let o = this.reader.tell();
			this.reader.seek(a);
			let s;
			return s = n ? this._readArrayValue(e) : this._readScalarValue(t), this.reader.seek(o), s;
		}
		_readInlinedValue(e) {
			let t = e.typeEnum, n = e.getInlinedValue(), i = this._conversionView;
			switch (t) {
				case r.Bool: return n !== 0;
				case r.UChar: return n & 255;
				case r.Int:
				case r.UInt: return n;
				case r.Float: return i.setUint32(0, n, !0), i.getFloat32(0, !0);
				case r.Double: return i.setUint32(0, n, !0), i.getFloat32(0, !0);
				case r.Token: return this.tokens[n] || ``;
				case r.String: return this.tokens[this.strings[n]] || ``;
				case r.AssetPath: return this.tokens[n] || ``;
				case r.Specifier: return n;
				case r.Permission:
				case r.Variability: return n;
				case r.Vec2h: return i.setUint32(0, n, !0), [this._halfToFloat(i.getUint16(0, !0)), this._halfToFloat(i.getUint16(2, !0))];
				case r.Vec2f:
				case r.Vec2d:
				case r.Vec2i: return i.setUint32(0, n, !0), [i.getInt8(0), i.getInt8(1)];
				case r.Vec3f:
				case r.Vec3d:
				case r.Vec3h:
				case r.Vec3i: return i.setUint32(0, n, !0), [
					i.getInt8(0),
					i.getInt8(1),
					i.getInt8(2)
				];
				case r.Vec4f:
				case r.Vec4d:
				case r.Vec4h:
				case r.Vec4i: return i.setUint32(0, n, !0), [
					i.getInt8(0),
					i.getInt8(1),
					i.getInt8(2),
					i.getInt8(3)
				];
				case r.Matrix2d: return i.setUint32(0, n, !0), [
					i.getInt8(0),
					0,
					0,
					i.getInt8(1)
				];
				case r.Matrix3d: return i.setUint32(0, n, !0), [
					i.getInt8(0),
					0,
					0,
					0,
					i.getInt8(1),
					0,
					0,
					0,
					i.getInt8(2)
				];
				case r.Matrix4d: return i.setUint32(0, n, !0), [
					i.getInt8(0),
					0,
					0,
					0,
					0,
					i.getInt8(1),
					0,
					0,
					0,
					0,
					i.getInt8(2),
					0,
					0,
					0,
					0,
					i.getInt8(3)
				];
				default: return n;
			}
		}
		_readTimeSamples(e) {
			let t = this.reader, n = e.payload, r = t.tell();
			t.seek(n);
			let i = t.tell(), a = t.readInt64();
			t.seek(i + a);
			let c = new l(t.readUint32(), t.readUint32()), u = this._readValue(c), d = i + a + 8;
			t.seek(d);
			let f = t.tell(), p = t.readInt64();
			t.seek(f + p);
			let m = t.readUint64(), h = [];
			for (let e = 0; e < m; e++) {
				let e = t.readUint32(), n = t.readUint32();
				h.push(new l(e, n));
			}
			let g = [];
			for (let e = 0; e < m; e++) g.push(this._readValue(h[e]));
			return t.seek(r), {
				times: u instanceof Float64Array ? Array.from(u) : Array.isArray(u) ? u : [u],
				values: g
			};
		}
		_readScalarValue(e) {
			let t = this.reader;
			switch (e) {
				case r.Invalid: return null;
				case r.Bool: return t.readUint8() !== 0;
				case r.UChar: return t.readUint8();
				case r.Int: return t.readInt32();
				case r.UInt: return t.readUint32();
				case r.Int64: return t.readInt64();
				case r.UInt64: return t.readUint64();
				case r.Half: return this._readHalf();
				case r.Float: return t.readFloat32();
				case r.Double: return t.readFloat64();
				case r.String:
				case r.Token: {
					let e = t.readUint32();
					return this.tokens[e] || ``;
				}
				case r.AssetPath: {
					let e = t.readUint32();
					return this.tokens[e] || ``;
				}
				case r.Vec2f: return [t.readFloat32(), t.readFloat32()];
				case r.Vec2d: return [t.readFloat64(), t.readFloat64()];
				case r.Vec2i: return [t.readInt32(), t.readInt32()];
				case r.Vec3f: return [
					t.readFloat32(),
					t.readFloat32(),
					t.readFloat32()
				];
				case r.Vec3d: return [
					t.readFloat64(),
					t.readFloat64(),
					t.readFloat64()
				];
				case r.Vec3i: return [
					t.readInt32(),
					t.readInt32(),
					t.readInt32()
				];
				case r.Vec4f: return [
					t.readFloat32(),
					t.readFloat32(),
					t.readFloat32(),
					t.readFloat32()
				];
				case r.Vec4d: return [
					t.readFloat64(),
					t.readFloat64(),
					t.readFloat64(),
					t.readFloat64()
				];
				case r.Quatf: return [
					t.readFloat32(),
					t.readFloat32(),
					t.readFloat32(),
					t.readFloat32()
				];
				case r.Quatd: return [
					t.readFloat64(),
					t.readFloat64(),
					t.readFloat64(),
					t.readFloat64()
				];
				case r.Matrix4d: {
					let e = [];
					for (let n = 0; n < 16; n++) e.push(t.readFloat64());
					return e;
				}
				case r.TokenVector: {
					let e = t.readUint64(), n = [];
					for (let r = 0; r < e; r++) {
						let e = t.readUint32();
						n.push(this.tokens[e] || ``);
					}
					return n;
				}
				case r.PathVector: {
					let e = t.readUint64(), n = [];
					for (let r = 0; r < e; r++) {
						let e = t.readUint32();
						n.push(this.paths[e] || ``);
					}
					return n;
				}
				case r.DoubleVector: {
					let e = t.readUint64(), n = new Float64Array(e);
					for (let r = 0; r < e; r++) n[r] = t.readFloat64();
					return n;
				}
				case r.Dictionary: {
					let e = t.readUint64(), n = {};
					for (let r = 0; r < e; r++) {
						let e = t.readUint32(), r = this.tokens[e], i = t.position + t.readInt64(), a = t.position;
						t.position = i;
						let s = new l(t.readUint64()), c = null;
						s.isInlined ? c = this._readInlinedValue(s) : s.isArray ? (t.position = s.payload, c = this._readArrayValue(s)) : (t.position = s.payload, c = this._readScalarValue(s.typeEnum)), t.position = a, r !== void 0 && c !== null && (n[r] = c);
					}
					return n;
				}
				case r.TokenListOp:
				case r.StringListOp:
				case r.IntListOp:
				case r.Int64ListOp:
				case r.UIntListOp:
				case r.UInt64ListOp: return null;
				case r.PathListOp: {
					let e = t.readUint8(), n = !!(e & 2), r = !!(e & 4), i = !!(e & 8), a = !!(e & 16), o = !!(e & 32), s = !!(e & 64), c = () => {
						let e = t.readUint64(), n = [];
						for (let r = 0; r < e; r++) {
							let e = t.readUint32();
							n.push(this.paths[e]);
						}
						return n;
					}, l = null, u = null, d = null, f = null;
					return n && (l = c()), r && (u = c()), o && (d = c()), s && (f = c()), i && c(), a && c(), d && d.length > 0 ? d : l && l.length > 0 ? l : f && f.length > 0 ? f : u && u.length > 0 ? u : null;
				}
				case r.VariantSelectionMap: {
					let e = t.readUint64(), n = {};
					for (let r = 0; r < e; r++) {
						let e = t.readUint32(), r = t.readUint32(), i = this.tokens[this.strings[e]], a = this.tokens[this.strings[r]];
						i && a && (n[i] = a);
					}
					return n;
				}
				default: return console.warn(`USDCParser: Unsupported scalar type`, e), null;
			}
		}
		_readArrayValue(e) {
			let t = this.reader, n = e.typeEnum, i = e.isCompressed, a;
			if (a = this.version.major === 0 && this.version.minor < 7 ? t.readUint32() : t.readUint64(), !Number.isSafeInteger(a) || a < 0) throw RangeError(`USDCParser: Invalid array size ` + a + ` for type ` + n + `.`);
			if (a > 2147483647) throw RangeError(`USDCParser: Array size ` + a + ` exceeds implementation limits.`);
			if (a === 0) return [];
			if (i) return this._readCompressedArray(n, a);
			switch (n) {
				case r.Int: {
					let e = new Int32Array(a);
					for (let n = 0; n < a; n++) e[n] = t.readInt32();
					return e;
				}
				case r.UInt: {
					let e = new Uint32Array(a);
					for (let n = 0; n < a; n++) e[n] = t.readUint32();
					return e;
				}
				case r.Float: {
					let e = new Float32Array(a);
					for (let n = 0; n < a; n++) e[n] = t.readFloat32();
					return e;
				}
				case r.Double: {
					let e = new Float64Array(a);
					for (let n = 0; n < a; n++) e[n] = t.readFloat64();
					return e;
				}
				case r.Vec2f: {
					let e = new Float32Array(a * 2);
					for (let n = 0; n < a * 2; n++) e[n] = t.readFloat32();
					return e;
				}
				case r.Vec3f: {
					let e = new Float32Array(a * 3);
					for (let n = 0; n < a * 3; n++) e[n] = t.readFloat32();
					return e;
				}
				case r.Vec4f: {
					let e = new Float32Array(a * 4);
					for (let n = 0; n < a * 4; n++) e[n] = t.readFloat32();
					return e;
				}
				case r.Vec3h: {
					let e = new Float32Array(a * 3);
					for (let t = 0; t < a * 3; t++) e[t] = this._readHalf();
					return e;
				}
				case r.Quatf: {
					let e = new Float32Array(a * 4);
					for (let n = 0; n < a * 4; n++) e[n] = t.readFloat32();
					return e;
				}
				case r.Quath: {
					let e = new Float32Array(a * 4);
					for (let t = 0; t < a * 4; t++) e[t] = this._readHalf();
					return e;
				}
				case r.Matrix4d: {
					let e = new Float64Array(a * 16);
					for (let n = 0; n < a * 16; n++) e[n] = t.readFloat64();
					return e;
				}
				case r.Token: {
					let e = [];
					for (let n = 0; n < a; n++) {
						let n = t.readUint32();
						e.push(this.tokens[n] || ``);
					}
					return e;
				}
				case r.Half: {
					let e = new Float32Array(a);
					for (let t = 0; t < a; t++) e[t] = this._readHalf();
					return e;
				}
				default: return console.warn(`USDCParser: Unsupported array type`, n), [];
			}
		}
		_readCompressedArray(e, t) {
			let n = this.reader;
			switch (e) {
				case r.Int:
				case r.UInt: {
					let e = n.readUint64(), r = n.readBytes(e);
					return o(r.buffer.slice(r.byteOffset, r.byteOffset + e), t);
				}
				case r.Float: {
					let e = n.readInt8();
					if (e === 105) {
						let e = n.readUint64(), r = n.readBytes(e), i = o(r.buffer.slice(r.byteOffset, r.byteOffset + e), t), a = new Float32Array(t);
						for (let e = 0; e < t; e++) a[e] = i[e];
						return a;
					}
					if (e === 116) {
						let e = n.readUint32(), r = new Float32Array(e);
						for (let t = 0; t < e; t++) r[t] = n.readFloat32();
						let i = n.readUint64(), a = n.readBytes(i), s = o(a.buffer.slice(a.byteOffset, a.byteOffset + i), t), c = new Float32Array(t);
						for (let e = 0; e < t; e++) c[e] = r[s[e]];
						return c;
					}
					return console.warn(`USDCParser: Unknown float compression code`, e), new Float32Array(t);
				}
				default: return console.warn(`USDCParser: Unsupported compressed array type`, e), [];
			}
		}
		_readHalf() {
			return this._halfToFloat(this.reader.readUint16());
		}
		_halfToFloat(e) {
			let r = (e & 32768) >> 15, i = (e & 31744) >> 10, a = e & 1023;
			return i === 0 ? a === 0 ? r ? -0 : 0 : (r ? -1 : 1) * n * (a / 1024) : i === 31 ? a ? NaN : r ? -1 / 0 : 1 / 0 : (r ? -1 : 1) * t[i] * (1 + a / 1024);
		}
		_getFieldsForSpec(e) {
			let t = {}, n = e.fieldSetIndex, r = 0;
			for (; n < this.fieldSets.length && r < 1e4;) {
				let e = this.fieldSets[n];
				if (e === 4294967295 || e === -1) break;
				let i = this.fields[e];
				if (i) {
					let e = this.tokens[i.tokenIndex];
					t[e] = this._readValue(i.valueRep);
				}
				n++, r++;
			}
			return t;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/usd/USDComposer.js
	var z = /^(.+?)\/\{(\w+)=(\w+)\}\/(.+)$/;
	var B$1 = {
		Unknown: 0,
		Attribute: 1,
		Connection: 2,
		Expression: 3,
		Mapper: 4,
		MapperArg: 5,
		Prim: 6,
		PseudoRoot: 7,
		Relationship: 8,
		RelationshipTarget: 9,
		Variant: 10,
		VariantSet: 11
	};
	var V = {
		projection: `perspective`,
		clippingRange: [1, 1e6],
		horizontalAperture: 20.955,
		verticalAperture: 15.2908,
		horizontalApertureOffset: 0,
		verticalApertureOffset: 0,
		focalLength: 50,
		focusDistance: 0,
		fStop: 0
	};
	var H = class H {
		constructor(e) {
			this.textureCache = {}, this.skinnedMeshes = [], this.manager = e, this.imageLoader = new Hd(e), this.texturePromises = [];
		}
		compose(e, t = {}, n = {}, r = ``) {
			this.specsByPath = e.specsByPath, this.assets = t, this.externalVariantSelections = n, this.basePath = r, this.skinnedMeshes = [], this.skeletons = {}, this.texturePromises = [], this._buildIndexes();
			let i = this.specsByPath[`/`], a = i ? i.fields : {};
			this.fps = a.timeCodesPerSecond || a.framesPerSecond || 24;
			let o = new sa();
			this._buildHierarchy(o, `/`), this._bindSkeletons();
			let s = Object.keys(this.skeletons);
			s.length === 1 && (o.skeleton = this.skeletons[s[0]].skeleton), o.animations = this._buildAnimations();
			let c = a.metersPerUnit;
			return c !== void 0 && c !== 1 && o.scale.setScalar(c), i && i.fields && i.fields.upAxis === `Z` && (o.rotation.x = -Math.PI / 2), o;
		}
		applyTransform(e, t, n = {}) {
			let r = {
				...t,
				...n
			}, i = r.xformOpOrder;
			if (i && i.length > 0) {
				let t = new V$5(), n = new V$5(), a = null;
				for (let e = 0; e < i.length; e++) {
					let o = i[e], s = o.startsWith(`!invert!`), c = s ? o.slice(8) : o;
					if (c === `xformOp:transform`) {
						let e = r[`xformOp:transform`];
						e && e.length === 16 && (n.set(e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14], e[3], e[7], e[11], e[15]), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:translate`) {
						let e = r[`xformOp:translate`];
						e && (n.makeTranslation(e[0], e[1], e[2]), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:translate:pivot`) {
						let e = r[`xformOp:translate:pivot`];
						e && (n.makeTranslation(e[0], e[1], e[2]), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:scale`) {
						let e = r[`xformOp:scale`];
						e && (Array.isArray(e) ? (n.makeScale(e[0], e[1], e[2]), a = [
							e[0],
							e[1],
							e[2]
						]) : (n.makeScale(e, e, e), a = [
							e,
							e,
							e
						]), s && n.invert(), t.multiply(n));
					} else if (/^xformOp:rotate(XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(c)) {
						let e = r[c];
						if (e) {
							let r = c.slice(-3).split(``).reverse().join(``), i = new Hi(e[0] * Math.PI / 180, e[1] * Math.PI / 180, e[2] * Math.PI / 180, r);
							n.makeRotationFromEuler(i), s && n.invert(), t.multiply(n);
						}
					} else if (c === `xformOp:rotateX`) {
						let e = r[`xformOp:rotateX`];
						e !== void 0 && (n.makeRotationX(e * Math.PI / 180), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:rotateY`) {
						let e = r[`xformOp:rotateY`];
						e !== void 0 && (n.makeRotationY(e * Math.PI / 180), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:rotateZ`) {
						let e = r[`xformOp:rotateZ`];
						e !== void 0 && (n.makeRotationZ(e * Math.PI / 180), s && n.invert(), t.multiply(n));
					} else if (c === `xformOp:orient`) {
						let e = r[`xformOp:orient`];
						if (e && e.length === 4) {
							let r = new ci(e[0], e[1], e[2], e[3]);
							n.makeRotationFromQuaternion(r), s && n.invert(), t.multiply(n);
						}
					}
				}
				if (e.matrix.copy(t), e.matrix.decompose(e.position, e.quaternion, e.scale), a) {
					let t = a[0] < 0, n = a[1] < 0, r = a[2] < 0;
					+!!t + +!!n + +!!r == 3 && (e.scale.set(a[0], a[1], a[2]), e.quaternion.set(e.quaternion.x, -e.quaternion.y, e.quaternion.z, -e.quaternion.w));
				}
			} else {
				if (r[`xformOp:translate`]) {
					let t = r[`xformOp:translate`];
					e.position.set(t[0], t[1], t[2]);
				}
				if (r[`xformOp:translate:pivot`]) {
					let t = r[`xformOp:translate:pivot`];
					e.pivot = new R$3(t[0], t[1], t[2]);
				}
				if (r[`xformOp:scale`]) {
					let t = r[`xformOp:scale`];
					Array.isArray(t) ? e.scale.set(t[0], t[1], t[2]) : e.scale.set(t, t, t);
				}
				if (r[`xformOp:rotateXYZ`]) {
					let t = r[`xformOp:rotateXYZ`];
					e.rotation.set(t[0] * Math.PI / 180, t[1] * Math.PI / 180, t[2] * Math.PI / 180);
				}
				if (r[`xformOp:orient`]) {
					let t = r[`xformOp:orient`];
					t.length === 4 && e.quaternion.set(t[0], t[1], t[2], t[3]);
				}
			}
		}
		_buildIndexes() {
			this.childrenByPath = /* @__PURE__ */ new Map(), this.attributesByPrimPath = /* @__PURE__ */ new Map(), this.materialsByRoot = /* @__PURE__ */ new Map(), this.shadersByMaterialPath = /* @__PURE__ */ new Map(), this.geomSubsetsByMeshPath = /* @__PURE__ */ new Map();
			for (let e in this.specsByPath) {
				let t = this.specsByPath[e];
				if (t.specType === B$1.Prim) {
					let n = e.lastIndexOf(`/`);
					if (n > 0) {
						let t = e.slice(0, n), r = e.slice(n + 1);
						this.childrenByPath.has(t) || this.childrenByPath.set(t, []), this.childrenByPath.get(t).push({
							name: r,
							path: e
						});
					} else if (n === 0 && e.length > 1) {
						let t = e.slice(1);
						this.childrenByPath.has(`/`) || this.childrenByPath.set(`/`, []), this.childrenByPath.get(`/`).push({
							name: t,
							path: e
						});
					}
					let r = t.fields.typeName;
					if (r === `Material`) {
						let t = e.split(`/`), n = t.length > 1 ? `/` + t[1] : `/`;
						this.materialsByRoot.has(n) || this.materialsByRoot.set(n, []), this.materialsByRoot.get(n).push(e);
					}
					if (r === `Shader` && n > 0) {
						let t = e.slice(0, n);
						for (; t.length > 0;) {
							let n = this.specsByPath[t];
							if (n && n.specType === B$1.Prim && n.fields.typeName === `Material`) {
								this.shadersByMaterialPath.has(t) || this.shadersByMaterialPath.set(t, []), this.shadersByMaterialPath.get(t).push(e);
								break;
							}
							let r = t.lastIndexOf(`/`);
							if (r <= 0) break;
							t = t.slice(0, r);
						}
					}
					if (r === `GeomSubset` && n > 0) {
						let t = e.slice(0, n);
						this.geomSubsetsByMeshPath.has(t) || this.geomSubsetsByMeshPath.set(t, []), this.geomSubsetsByMeshPath.get(t).push(e);
					}
				} else if (t.specType === B$1.Attribute || t.specType === B$1.Relationship) {
					let n = e.lastIndexOf(`.`);
					if (n > 0) {
						let r = e.slice(0, n), i = e.slice(n + 1);
						this.attributesByPrimPath.has(r) || this.attributesByPrimPath.set(r, /* @__PURE__ */ new Map()), this.attributesByPrimPath.get(r).set(i, t);
					}
				}
			}
		}
		_isDirectChild(e, t, n) {
			if (!t.startsWith(n)) return !1;
			let r = t.slice(n.length);
			return r.length === 0 || r.startsWith(`{`) ? !1 : !r.includes(`/`);
		}
		_buildHierarchy(e, t) {
			let n = [], r = /* @__PURE__ */ new Set(), i = this.childrenByPath.get(t);
			if (i) for (let e of i) r.has(e.path) || (r.add(e.path), n.push(e));
			let a = this._getVariantPaths(t);
			for (let e of a) {
				let t = this.childrenByPath.get(e);
				if (t) for (let e of t) r.has(e.path) || (r.add(e.path), n.push(e));
			}
			for (let { name: t, path: r } of n) {
				let n = this.specsByPath[r];
				if (!n || n.specType !== B$1.Prim) continue;
				let i = n.fields.typeName, a = this._getReferences(n);
				if (a.length > 0) {
					let o = this._getLocalVariantSelections(n.fields), s = [];
					for (let e of a) {
						let t = this._resolveReference(e, o);
						t && s.push(t);
					}
					if (s.length > 0) {
						let a = this._getAttributes(r);
						if (s.length === 1) {
							let o = this._findSingleMesh(s[0]);
							if (o && (i === `Xform` || !i)) {
								o.name = t, this.applyTransform(o, n.fields, a), this._applyMaterialBinding(o, r), e.add(o), this._buildHierarchy(o, r);
								continue;
							}
						}
						let o = new H$4();
						o.name = t, this.applyTransform(o, n.fields, a);
						for (let e of s) for (; e.children.length > 0;) o.add(e.children[0]);
						e.add(o), this._buildHierarchy(o, r);
						continue;
					}
				}
				if (i === `SkelRoot`) {
					let i = new H$4();
					i.name = t, i.userData.isSkelRoot = !0;
					let a = this._getAttributes(r);
					this.applyTransform(i, n.fields, a), e.add(i), this._buildHierarchy(i, r);
				} else if (i === `Skeleton`) {
					let t = this._buildSkeleton(r);
					t && (this.skeletons[r] = t), this._buildHierarchy(e, r);
				} else if (i !== `SkelAnimation`) {
					if (i === `Mesh`) {
						let t = this._buildMesh(r, n);
						t && (e.add(t), this._buildHierarchy(t, r));
					} else if (i === `Camera`) {
						let i = this._buildCamera(r);
						i.name = t;
						let a = this._getAttributes(r);
						this.applyTransform(i, n.fields, a), e.add(i), this._buildHierarchy(i, r);
					} else if (i === `DistantLight` || i === `SphereLight` || i === `RectLight` || i === `DiskLight`) {
						let a = this._buildLight(r, i);
						a.name = t;
						let o = this._getAttributes(r);
						this.applyTransform(a, n.fields, o), e.add(a), this._buildHierarchy(a, r);
					} else if (i === `Cube` || i === `Sphere` || i === `Cylinder` || i === `Cone` || i === `Capsule`) {
						let t = this._buildGeomPrimitive(r, n, i);
						t && (e.add(t), this._buildHierarchy(t, r));
					} else if (i !== `Material` && i !== `Shader` && i !== `GeomSubset`) {
						let i = new H$4();
						i.name = t;
						let a = this._getAttributes(r);
						this.applyTransform(i, n.fields, a), e.add(i), this._buildHierarchy(i, r);
					}
				}
			}
		}
		_getVariantPaths(e) {
			let t = this.specsByPath[e], n = t?.fields?.variantSetChildren, r = [];
			if (!n || n.length === 0) return r;
			for (let i of n) {
				let n = this.externalVariantSelections[i] || null;
				if (!n) {
					let e = t.fields.variantSelection;
					n = e ? e[i] : null;
				}
				if (!n) {
					let t = e + `/{` + i + `=}`, r = this.specsByPath[t];
					r?.fields?.variantChildren && (n = r.fields.variantChildren[0]);
				}
				if (n) {
					let t = e + `/{` + i + `=` + n + `}`;
					r.push(t);
				}
			}
			return r;
		}
		_resolveFilePath(e) {
			let t = e;
			if (t.startsWith(`./`) && (t = t.slice(2)), !this.basePath) return t;
			let n = this.basePath.endsWith(`/`) ? this.basePath : this.basePath + `/`;
			return bf.resolveURL(t, n);
		}
		_resolveReference(e, t = {}) {
			if (!e) return null;
			let n = e.match(/@([^@]+)@(?:<([^>]+)>)?/);
			if (!n) return null;
			let r = n[1], i = n[2], a = this._resolveFilePath(r), o = {
				...t,
				...this.externalVariantSelections
			}, s = this.assets[a];
			if (!s) return null;
			if (s.specsByPath) {
				let e = new H(this.manager);
				e.imageLoader.setCrossOrigin(this.imageLoader.crossOrigin), e.imageLoader.setPriority(this.imageLoader.priority), e.imageLoader.setCache(this.imageLoader.cache);
				let t = this._getBasePath(a), n = e.compose(s, this.assets, o, t);
				if (i) {
					let e = i.split(`/`).pop(), t = null;
					for (let r of n.children) if (r.name === e) {
						t = r;
						break;
					}
					if (t) {
						n.remove(t);
						let e = new sa();
						return e.add(t), e;
					}
				}
				return n;
			}
			return s.isGroup || s.isObject3D ? s.clone() : null;
		}
		_findSingleMesh(e) {
			for (let t of e.children) if (t.isMesh) return e.remove(t), t;
			if (e.children.length === 1) {
				let t = e.children[0];
				if (t.children && t.children.length === 1) {
					let e = t.children[0];
					if (e.isMesh && !this._hasNonIdentityTransform(t)) return t.remove(e), e;
				}
			}
			return null;
		}
		_hasNonIdentityTransform(e) {
			let t = e.position, n = e.rotation, r = e.scale, i = t.x !== 0 || t.y !== 0 || t.z !== 0, a = n.x !== 0 || n.y !== 0 || n.z !== 0, o = r.x !== 1 || r.y !== 1 || r.z !== 1;
			return i || a || o;
		}
		_getBasePath(e) {
			let t = e.lastIndexOf(`/`);
			return t >= 0 ? e.slice(0, t) : ``;
		}
		_getLocalVariantSelections(e) {
			let t = {};
			if (e.variantSelection) for (let n in e.variantSelection) t[n] = e.variantSelection[n];
			return t;
		}
		_getReferences(e) {
			let t = [];
			if (e.fields.references && e.fields.references.length > 0) {
				let n = e.fields.references[0];
				if (typeof n == `string`) {
					let e = n.matchAll(/@([^@]+)@(?:<([^>]+)>)?/g);
					for (let n of e) t.push(n[0]);
				} else n.assetPath && t.push(`@` + n.assetPath + `@`);
			}
			if (t.length === 0 && e.fields.payload) {
				let n = e.fields.payload;
				typeof n == `string` ? t.push(n) : n.assetPath && t.push(`@` + n.assetPath + `@`);
			}
			return t;
		}
		_resolveAttributeValue(e, t = /* @__PURE__ */ new Set()) {
			let n = String(e).replace(/<|>/g, ``);
			if (t.has(n)) return;
			let r = this.specsByPath[n]?.fields;
			if (!r) return;
			let i = new Set(t);
			if (i.add(n), r.connectionPaths) for (let e of r.connectionPaths) {
				let t = this._resolveAttributeValue(e, i);
				if (t !== void 0) return t;
			}
			if (r.default !== void 0) return r.default;
			let { times: a, values: o } = r.timeSamples || {};
			if (a && o && a.length > 0) {
				let e = a.indexOf(0);
				return o[e >= 0 ? e : 0];
			}
		}
		_getAttributes(e) {
			let t = {};
			this._collectAttributesFromPath(e, t);
			let n = e.match(z);
			if (n) {
				let r = n[1], i = n[4], a = this._getVariantPaths(r);
				for (let n of a) {
					if (e.startsWith(n)) continue;
					let r = n + `/` + i;
					this._collectAttributesFromPath(r, t);
				}
			} else {
				let n = e.split(`/`);
				for (let e = 1; e < n.length - 1; e++) {
					let r = n.slice(0, e + 1).join(`/`), i = n.slice(e + 1).join(`/`), a = this._getVariantPaths(r);
					for (let e of a) {
						let n = e + `/` + i;
						this._collectAttributesFromPath(n, t);
					}
				}
			}
			return t;
		}
		_collectAttributesFromPath(e, t) {
			let n = this.attributesByPrimPath.get(e);
			if (n) for (let [r, i] of n) {
				let n = this._resolveAttributeValue(e + `.` + r);
				n !== void 0 && (t[r] = n), i.fields?.elementSize !== void 0 && (t[r + `:elementSize`] = i.fields.elementSize), r.startsWith(`primvars:`) && i.fields?.typeName !== void 0 && (t[r + `:typeName`] = i.fields.typeName);
			}
		}
		_applyDisplayPrimvars(e, t, n = !0) {
			let r = t[`primvars:displayColor`];
			if (r && r.length >= 3) {
				let t = (e) => {
					e.color && e.color.r === 1 && e.color.g === 1 && e.color.b === 1 && !e.map && e.color.setRGB(r[0], r[1], r[2], "srgb-linear");
				};
				Array.isArray(e) ? e.forEach(t) : t(e);
			}
			let i = t[`primvars:displayOpacity`];
			if (i && i.length === 1 && n) {
				let t = i[0], n = (e) => {
					t < 1 && e.opacity === 1 && e.transparent === !1 && (e.opacity = t, e.transparent = !0);
				};
				Array.isArray(e) ? e.forEach(n) : n(e);
			}
		}
		_buildGeomPrimitive(e, n, r) {
			let a = this._getAttributes(e), o = e.split(`/`).pop(), l;
			switch (r) {
				case `Cube`: {
					let e = a.size || 2;
					l = new Kc(e, e, e);
					break;
				}
				case `Sphere`:
					l = new Du(a.radius || 1, 32, 16);
					break;
				case `Cylinder`: {
					let e = a.height || 2, t = a.radius || 1;
					l = new Yc(t, t, e, 32);
					break;
				}
				case `Cone`: {
					let e = a.height || 2;
					l = new Xc(a.radius || 1, e, 32);
					break;
				}
				case `Capsule`: {
					let e = a.height || 1;
					l = new qc(a.radius || .5, e, 16, 32);
					break;
				}
			}
			let u = a.axis || `Z`;
			u === `X` ? l.rotateZ(-Math.PI / 2) : u === `Z` && l.rotateX(Math.PI / 2);
			let d = this._buildMaterial(e, n.fields);
			this._applyDisplayPrimvars(d, a);
			let f = new ms(l, d);
			return f.name = o, this.applyTransform(f, n.fields, a), f;
		}
		_buildMesh(e, t) {
			let n = this._getAttributes(e), r = n[`primvars:skel:jointIndices`], i = n[`primvars:skel:jointWeights`], a = r && i && r.length > 0 && i.length > 0, o = this._getGeomSubsets(e), s, c;
			if (o.length > 0) {
				s = this._buildGeometryWithSubsets(n, o, a);
				let r = this._getMaterialPath(e, t.fields);
				c = o.map((e) => {
					let t = e.materialPath || r;
					return this._buildMaterialForPath(t);
				});
			} else s = this._buildGeometry(e, n, a), c = this._buildMaterial(e, t.fields);
			if (this._applyDisplayPrimvars(c, n, o.length === 0), s.hasAttribute(`normal`) === !1) {
				let e = Array.isArray(c) ? c : [c];
				for (let t of e) t.flatShading = !0;
			}
			let l;
			if (a) {
				l = new Es(s, c);
				let t = this.specsByPath[e + `.skel:skeleton`];
				t ||= this.specsByPath[e + `.rel skel:skeleton`];
				let r = null;
				t && (t.fields.targetPaths && t.fields.targetPaths.length > 0 ? r = t.fields.targetPaths[0] : t.fields.default && (r = t.fields.default.replace(/<|>/g, ``)));
				let i = n[`skel:joints`], a = n[`primvars:skel:geomBindTransform`];
				this.skinnedMeshes.push({
					mesh: l,
					skeletonPath: r,
					path: e,
					localJoints: i,
					geomBindTransform: a
				});
			} else l = new ms(s, c);
			return l.name = e.split(`/`).pop(), this.applyTransform(l, t.fields, n), l;
		}
		_buildCamera(e) {
			let t = this._getAttributes(e), n = t.projection, r = typeof n == `string` ? n.toLowerCase() : V.projection, i = t.clippingRange || V.clippingRange, a = Math.max(2 ** -52, this._parseNumber(i[0], V.clippingRange[0])), o = Math.max(a + 2 ** -52, this._parseNumber(i[1], V.clippingRange[1])), s = this._parseNumber(t.horizontalAperture, V.horizontalAperture), c = this._parseNumber(t.verticalAperture, V.verticalAperture), l = this._parseNumber(t.horizontalApertureOffset, V.horizontalApertureOffset), u = this._parseNumber(t.verticalApertureOffset, V.verticalApertureOffset), d = this._parseNumber(t.focalLength, V.focalLength), f = this._parseNumber(t.focusDistance, V.focusDistance), p = this._parseNumber(t.fStop, V.fStop), m;
			if (r === `orthographic`) {
				let e = s / 10, t = c / 10, n = l / 10, r = u / 10;
				m = new df(n - e * .5, n + e * .5, r + t * .5, r - t * .5, a, o);
			} else {
				let e = Math.max(2 ** -52, c), t = Math.max(2 ** -52, d), n = s / e;
				m = new of(2 * Math.atan(e / (2 * t)) * 180 / Math.PI, n, a, o), m.filmGauge = Math.max(s, c), m.filmOffset = l, m.focus = f, m.setFocalLength(t), u !== 0 && (m.userData.verticalApertureOffset = u);
			}
			return m.userData.fStop = p, m.userData.usdProjection = r, m;
		}
		_buildLight(e, t) {
			let n = this._getAttributes(e), r = this._parseNumber(n[`inputs:intensity`], 1), i = n[`inputs:color`] || [
				1,
				1,
				1
			], a = n[`inputs:enableColorTemperature`] === !0, s = this._parseNumber(n[`inputs:colorTemperature`], 6500), c = new U$3(i[0], i[1], i[2]);
			if (a) {
				let e = this._colorTemperature(s);
				c.multiply(e);
			}
			let u;
			switch (t) {
				case `DistantLight`:
					u = new pf(c, r), u.target.position.set(0, 0, -1), u.add(u.target);
					break;
				case `SphereLight`: {
					let e = this._parseNumber(n[`inputs:shaping:cone:angle`], 0);
					if (e > 0) u = new cf(c, r, 0, e * Math.PI / 180, this._parseNumber(n[`inputs:shaping:cone:softness`], 0)), u.target.position.set(0, 0, -1), u.add(u.target);
					else u = new uf(c, r);
					break;
				}
				case `RectLight`:
					u = new hf(c, r, this._parseNumber(n[`inputs:width`], 1), this._parseNumber(n[`inputs:height`], 1));
					break;
				case `DiskLight`: {
					let e = this._parseNumber(n[`inputs:radius`], .5) * 2;
					u = new hf(c, r, e, e);
					break;
				}
			}
			return u.position.set(0, 0, 0), u;
		}
		_colorTemperature(e) {
			let t = e / 100, n, r, i;
			return t <= 66 ? (n = 1, r = .3900815787690196 * Math.log(t) - .6318414437886275) : (n = 1.292936186062745 * (t - 60) ** -.1332047592, r = 1.1298908608952942 * (t - 60) ** -.0755148492), i = t >= 66 ? 1 : t <= 19 ? 0 : .543206789110196 * Math.log(t - 10) - 1.19625408914, new U$3(Math.min(Math.max(n, 0), 1), Math.min(Math.max(r, 0), 1), Math.min(Math.max(i, 0), 1));
		}
		_parseNumber(e, t) {
			let n = Number(e);
			return Number.isFinite(n) ? n : t;
		}
		_getGeomSubsets(e) {
			let t = [], n = this.geomSubsetsByMeshPath.get(e);
			if (!n) return t;
			for (let e of n) {
				let n = this._getAttributes(e).indices;
				if (!n || n.length === 0) continue;
				let r = this._getMaterialBindingTarget(e);
				t.push({
					name: e.split(`/`).pop(),
					indices: n,
					materialPath: r
				});
			}
			return t;
		}
		_getMaterialBindingSpec(e) {
			let t = e + `.material:binding`, n = this.specsByPath[t] || null, r = e.split(`/`);
			for (let e = 1; e < r.length; e++) {
				let t = r.slice(0, e + 1).join(`/`), i = r.slice(e + 1).join(`/`), a = this._getVariantPaths(t);
				for (let e of a) {
					let t = i ? e + `/` + i + `.material:binding` : e + `.material:binding`, r = this.specsByPath[t];
					r?.fields?.targetPaths?.length > 0 && (n = r);
				}
			}
			return n;
		}
		_getMaterialBindingTarget(e) {
			let t = e.split(`/`).filter(Boolean), n = null;
			for (let e = 0; e < t.length; e++) {
				let r = `/` + t.slice(0, e + 1).join(`/`), i = this._getMaterialBindingSpec(r);
				i?.fields?.targetPaths?.length && (n && n.fields?.bindMaterialAs === `strongerThanDescendants` || (n = i));
			}
			return n?.fields.targetPaths[0] || null;
		}
		_buildGeometry(e, t, i = !1) {
			let a = new J$3(), o = t.points;
			if (!o || o.length === 0) return a;
			let s = t.faceVertexIndices, c = t.faceVertexCounts, l = t[`primvars:arnold:polygon_holes`], u = this._buildHoleMap(l), d = s, f = null;
			if (c && c.length > 0) {
				let e = this._triangulateIndicesWithPattern(s, c, o, u);
				d = e.indices, f = e.pattern;
			}
			let p = o;
			d && d.length > 0 && (p = this._expandAttribute(o, d, 3)), a.setAttribute(`position`, new G$3(new Float32Array(p), 3));
			let m = t.normals || t[`primvars:normals`], h = t[`normals:indices`] || t[`primvars:normals:indices`];
			if (m && m.length > 0) {
				let e = m;
				if (h && h.length > 0 && f) {
					let t = this._applyTriangulationPattern(h, f);
					e = this._expandAttribute(m, t, 3);
				} else if (m.length === o.length) d && d.length > 0 && (e = this._expandAttribute(m, d, 3));
				else if (f) {
					let t = this._applyTriangulationPattern(Array.from({ length: m.length / 3 }, (e, t) => t), f);
					e = this._expandAttribute(m, t, 3);
				}
				a.setAttribute(`normal`, new G$3(new Float32Array(e), 3));
			} else if (t.subdivisionScheme !== `none` && t.subdivisionScheme !== `bilinear`) {
				let e = this._computeVertexNormals(o, d);
				a.setAttribute(`normal`, new G$3(new Float32Array(this._expandAttribute(e, d, 3)), 3));
			}
			let { uvs: g, uvIndices: _ } = this._findUVPrimvar(t), v = s ? s.length : 0;
			if (g && g.length > 0) {
				let e = g;
				if (_ && _.length > 0 && f) {
					let t = this._applyTriangulationPattern(_, f);
					e = this._expandAttribute(g, t, 2);
				} else if (d && g.length / 2 == o.length / 3) e = this._expandAttribute(g, d, 2);
				else if (f && g.length / 2 === v) {
					let t = this._applyTriangulationPattern(Array.from({ length: v }, (e, t) => t), f);
					e = this._expandAttribute(g, t, 2);
				}
				a.setAttribute(`uv`, new G$3(new Float32Array(e), 2));
			}
			let { uvs2: y, uv2Indices: b } = this._findUV2Primvar(t);
			if (y && y.length > 0) {
				let e = y;
				if (b && b.length > 0 && f) {
					let t = this._applyTriangulationPattern(b, f);
					e = this._expandAttribute(y, t, 2);
				} else if (d && y.length / 2 == o.length / 3) e = this._expandAttribute(y, d, 2);
				else if (f && y.length / 2 === v) {
					let t = this._applyTriangulationPattern(Array.from({ length: v }, (e, t) => t), f);
					e = this._expandAttribute(y, t, 2);
				}
				a.setAttribute(`uv1`, new G$3(new Float32Array(e), 2));
			}
			if (i) {
				let e = t[`primvars:skel:jointIndices`], r = t[`primvars:skel:jointWeights`], i = t[`primvars:skel:jointIndices:elementSize`] || 4;
				if (e && r) {
					let t = p.length / 3, o, s;
					d && d.length > 0 ? (o = this._expandAttribute(e, d, i), s = this._expandAttribute(r, d, i)) : (o = e, s = r);
					let c = new Uint16Array(t * 4), l = new Float32Array(t * 4);
					this._selectTopWeights(o, s, i, t, c, l), a.setAttribute(`skinIndex`, new G$3(c, 4)), a.setAttribute(`skinWeight`, new G$3(l, 4));
				}
			}
			return a;
		}
		_buildGeometryWithSubsets(e, t, i = !1) {
			let a = new J$3(), o = e.points;
			if (!o || o.length === 0) return a;
			let s = e.faceVertexIndices, c = e.faceVertexCounts;
			if (!c || c.length === 0) return a;
			let l = e[`primvars:arnold:polygon_holes`], u = this._buildHoleMap(l), d = u.holeFaces, f = u.parentToHoles, { uvs: p, uvIndices: m } = this._findUVPrimvar(e), { uvs2: h, uv2Indices: g } = this._findUV2Primvar(e), _ = e.normals || e[`primvars:normals`], v = e[`normals:indices`] || e[`primvars:normals:indices`], y = i ? e[`primvars:skel:jointIndices`] : null, b = i ? e[`primvars:skel:jointWeights`] : null, x = e[`primvars:skel:jointIndices:elementSize`] || 4, S = [], C = 0;
			for (let e = 0; e < c.length; e++) {
				if (S.push(C), d.has(e)) continue;
				let t = c[e], n = f.get(e);
				if (n && n.length > 0) {
					let e = t;
					for (let t of n) e += c[t];
					C += e - 2;
				} else t >= 3 && (C += t - 2);
			}
			let w = new Int32Array(C).fill(-1);
			for (let e = 0; e < t.length; e++) {
				let n = t[e];
				for (let t = 0; t < n.indices.length; t++) {
					let r = n.indices[t];
					if (r >= c.length) continue;
					let i = S[r], a = c[r] - 2;
					for (let t = 0; t < a; t++) w[i + t] = e;
				}
			}
			let T = [];
			for (let e = 0; e < C; e++) T.push({
				original: e,
				subset: w[e]
			});
			T.sort((e, t) => e.subset - t.subset);
			let E = [], D = T.length > 0 ? T[0].subset : -1, O = 0;
			for (let e = 0; e < T.length; e++) T[e].subset !== D && (D >= 0 && E.push({
				start: O * 3,
				count: (e - O) * 3,
				materialIndex: D
			}), D = T[e].subset, O = e);
			D >= 0 && T.length > O && E.push({
				start: O * 3,
				count: (T.length - O) * 3,
				materialIndex: D
			});
			for (let e of E) a.addGroup(e.start, e.count, e.materialIndex);
			let { indices: k, pattern: A } = this._triangulateIndicesWithPattern(s, c, o, u), j = c.reduce((e, t) => e + t, 0), M = p && !m && p.length / 2 === j || h && !g && h.length / 2 === j ? this._applyTriangulationPattern(Array.from({ length: j }, (e, t) => t), A) : null, N = m ? this._applyTriangulationPattern(m, A) : p && p.length / 2 === j ? M : null, P = g ? this._applyTriangulationPattern(g, A) : h && h.length / 2 === j ? M : null, F = _ && v && v.length > 0, I = _ && _.length / 3 === j, L = F ? this._applyTriangulationPattern(v, A) : I ? this._applyTriangulationPattern(Array.from({ length: j }, (e, t) => t), A) : null, R = !_ && k.length > 0 && e.subdivisionScheme !== `none` && e.subdivisionScheme !== `bilinear` ? this._computeVertexNormals(o, k) : null, z = C * 3, B = new Float32Array(z * 3), V = p ? new Float32Array(z * 2) : null, H = h ? new Float32Array(z * 2) : null, U = _ || R ? new Float32Array(z * 3) : null, W = y ? new Uint16Array(z * x) : null, G = b ? new Float32Array(z * x) : null;
			for (let e = 0; e < T.length; e++) {
				let t = T[e].original;
				for (let n = 0; n < 3; n++) {
					let r = t * 3 + n, i = e * 3 + n, a = k[r];
					if (B[i * 3] = o[a * 3], B[i * 3 + 1] = o[a * 3 + 1], B[i * 3 + 2] = o[a * 3 + 2], V && p) {
						if (N) {
							let e = N[r];
							V[i * 2] = p[e * 2], V[i * 2 + 1] = p[e * 2 + 1];
						} else p.length / 2 == o.length / 3 && (V[i * 2] = p[a * 2], V[i * 2 + 1] = p[a * 2 + 1]);
					}
					if (H && h) {
						if (P) {
							let e = P[r];
							H[i * 2] = h[e * 2], H[i * 2 + 1] = h[e * 2 + 1];
						} else h.length / 2 == o.length / 3 && (H[i * 2] = h[a * 2], H[i * 2 + 1] = h[a * 2 + 1]);
					}
					if (U) {
						if (_ && L) {
							let e = L[r];
							U[i * 3] = _[e * 3], U[i * 3 + 1] = _[e * 3 + 1], U[i * 3 + 2] = _[e * 3 + 2];
						} else _ && _.length === o.length ? (U[i * 3] = _[a * 3], U[i * 3 + 1] = _[a * 3 + 1], U[i * 3 + 2] = _[a * 3 + 2]) : R && (U[i * 3] = R[a * 3], U[i * 3 + 1] = R[a * 3 + 1], U[i * 3 + 2] = R[a * 3 + 2]);
					}
					if (W && G && y && b) for (let e = 0; e < x; e++) W[i * x + e] = y[a * x + e] || 0, G[i * x + e] = b[a * x + e] || 0;
				}
			}
			if (a.setAttribute(`position`, new G$3(B, 3)), V && a.setAttribute(`uv`, new G$3(V, 2)), H && a.setAttribute(`uv1`, new G$3(H, 2)), U && a.setAttribute(`normal`, new G$3(U, 3)), W && G) {
				let e = new Uint16Array(z * 4), t = new Float32Array(z * 4);
				this._selectTopWeights(W, G, x, z, e, t), a.setAttribute(`skinIndex`, new G$3(e, 4)), a.setAttribute(`skinWeight`, new G$3(t, 4));
			}
			return a;
		}
		_selectTopWeights(e, t, n, r, i, a) {
			if (n <= 4) {
				for (let o = 0; o < r; o++) for (let r = 0; r < 4; r++) r < n ? (i[o * 4 + r] = e[o * n + r] || 0, a[o * 4 + r] = t[o * n + r] || 0) : (i[o * 4 + r] = 0, a[o * 4 + r] = 0);
				return;
			}
			let o = new Uint32Array(n);
			for (let s = 0; s < r; s++) {
				let r = s * n;
				for (let e = 0; e < n; e++) o[e] = e;
				for (let e = 0; e < 4; e++) {
					let i = e, a = t[r + o[e]] || 0;
					for (let s = e + 1; s < n; s++) {
						let e = t[r + o[s]] || 0;
						e > a && (a = e, i = s);
					}
					if (i !== e) {
						let t = o[e];
						o[e] = o[i], o[i] = t;
					}
				}
				let c = 0;
				for (let e = 0; e < 4; e++) c += t[r + o[e]] || 0;
				for (let n = 0; n < 4; n++) {
					let l = o[n];
					c > 0 ? (i[s * 4 + n] = e[r + l] || 0, a[s * 4 + n] = (t[r + l] || 0) / c) : (i[s * 4 + n] = 0, a[s * 4 + n] = 0);
				}
			}
		}
		_findUVPrimvar(e) {
			for (let t in e) {
				if (!t.startsWith(`primvars:`) || t.endsWith(`:typeName`) || t.endsWith(`:elementSize`) || t.endsWith(`:indices`) || t.includes(`skel:`)) continue;
				let n = e[t + `:typeName`];
				if (n && n.includes(`texCoord`)) return {
					uvs: e[t],
					uvIndices: e[t + `:indices`]
				};
			}
			return {
				uvs: e[`primvars:st`] || e[`primvars:UVMap`],
				uvIndices: e[`primvars:st:indices`]
			};
		}
		_findUV2Primvar(e) {
			return {
				uvs2: e[`primvars:st1`],
				uv2Indices: e[`primvars:st1:indices`]
			};
		}
		_buildHoleMap(e) {
			if (!e || e.length === 0) return {
				parentToHoles: /* @__PURE__ */ new Map(),
				holeFaces: /* @__PURE__ */ new Set()
			};
			let t = /* @__PURE__ */ new Map(), n = /* @__PURE__ */ new Set();
			for (let r = 0; r < e.length; r += 2) {
				let i = e[r], a = e[r + 1];
				n.add(i), t.has(a) || t.set(a, []), t.get(a).push(i);
			}
			return {
				parentToHoles: t,
				holeFaces: n
			};
		}
		_triangulateIndicesWithPattern(e, t, n = null, r = null) {
			let i = [], a = [], o = [], s = 0;
			for (let e = 0; e < t.length; e++) o.push(s), s += t[e];
			let c = r?.parentToHoles || /* @__PURE__ */ new Map(), l = r?.holeFaces || /* @__PURE__ */ new Set(), u = 0;
			for (let r = 0; r < t.length; r++) {
				let s = t[r];
				if (l.has(r)) {
					u += s;
					continue;
				}
				let d = c.get(r);
				if (d && d.length > 0 && n && n.length > 0) {
					let r = /* @__PURE__ */ new Map(), c = [];
					for (let t = 0; t < s; t++) {
						let n = e[u + t];
						c.push(n), r.set(n, u + t);
					}
					let l = [];
					for (let n of d) {
						let i = o[n], a = t[n], s = [];
						for (let t = 0; t < a; t++) {
							let n = e[i + t];
							s.push(n), r.set(n, i + t);
						}
						l.push(s);
					}
					let f = this._triangulateNGonWithHoles(c, l, n);
					for (let e of f) i.push(e[0], e[1], e[2]), a.push(r.get(e[0]), r.get(e[1]), r.get(e[2]));
				} else if (s === 3) i.push(e[u], e[u + 1], e[u + 2]), a.push(u, u + 1, u + 2);
				else if (s === 4) i.push(e[u], e[u + 1], e[u + 2], e[u], e[u + 2], e[u + 3]), a.push(u, u + 1, u + 2, u, u + 2, u + 3);
				else if (s > 4) {
					if (n && n.length > 0) {
						let t = [];
						for (let n = 0; n < s; n++) t.push(e[u + n]);
						let r = this._triangulateNGon(t, n);
						for (let e of r) i.push(e[0], e[1], e[2]), a.push(u + t.indexOf(e[0]), u + t.indexOf(e[1]), u + t.indexOf(e[2]));
					} else for (let t = 1; t < s - 1; t++) i.push(e[u], e[u + t], e[u + t + 1]), a.push(u, u + t, u + t + 1);
				}
				u += s;
			}
			return {
				indices: i,
				pattern: a
			};
		}
		_applyTriangulationPattern(e, t) {
			let n = [];
			for (let r = 0; r < t.length; r++) n.push(e[t[r]]);
			return n;
		}
		_triangulateNGon(e, t) {
			let n = [], r = [];
			for (let n of e) r.push(new R$3(t[n * 3], t[n * 3 + 1], t[n * 3 + 2]));
			let i = new R$3();
			for (let e = 0; e < r.length; e++) {
				let t = r[e], n = r[(e + 1) % r.length];
				i.x += (t.y - n.y) * (t.z + n.z), i.y += (t.z - n.z) * (t.x + n.x), i.z += (t.x - n.x) * (t.y + n.y);
			}
			i.normalize();
			let a = new R$3(), o = new R$3();
			Math.abs(i.y) > .9 ? a.set(1, 0, 0) : a.set(0, 1, 0), o.crossVectors(i, a).normalize(), a.crossVectors(o, i).normalize();
			for (let e of r) n.push(new L$2(e.dot(a), e.dot(o)));
			let s = mu.triangulateShape(n, []), c = [];
			for (let t of s) c.push([
				e[t[0]],
				e[t[1]],
				e[t[2]]
			]);
			return c;
		}
		_triangulateNGonWithHoles(e, t, n) {
			let r = [];
			for (let t of e) r.push(new R$3(n[t * 3], n[t * 3 + 1], n[t * 3 + 2]));
			let i = new R$3();
			for (let e = 0; e < r.length; e++) {
				let t = r[e], n = r[(e + 1) % r.length];
				i.x += (t.y - n.y) * (t.z + n.z), i.y += (t.z - n.z) * (t.x + n.x), i.z += (t.x - n.x) * (t.y + n.y);
			}
			i.normalize();
			let a = new R$3(), o = new R$3();
			Math.abs(i.y) > .9 ? a.set(1, 0, 0) : a.set(0, 1, 0), o.crossVectors(i, a).normalize(), a.crossVectors(o, i).normalize();
			let s = [];
			for (let e of r) s.push(new L$2(e.dot(a), e.dot(o)));
			let c = [];
			for (let e of t) {
				let t = [];
				for (let r of e) {
					let e = new R$3(n[r * 3], n[r * 3 + 1], n[r * 3 + 2]);
					t.push(new L$2(e.dot(a), e.dot(o)));
				}
				c.push(t);
			}
			let l = [...e];
			for (let e of t) l.push(...e);
			let u = mu.triangulateShape(s, c), d = [];
			for (let e of u) d.push([
				l[e[0]],
				l[e[1]],
				l[e[2]]
			]);
			return d;
		}
		_triangulateIndices(e, t) {
			let n = [], r = 0;
			for (let i = 0; i < t.length; i++) {
				let a = t[i];
				if (a === 3) n.push(e[r], e[r + 1], e[r + 2]);
				else if (a === 4) n.push(e[r], e[r + 1], e[r + 2], e[r], e[r + 2], e[r + 3]);
				else if (a > 4) for (let t = 1; t < a - 1; t++) n.push(e[r], e[r + t], e[r + t + 1]);
				r += a;
			}
			return n;
		}
		_expandAttribute(e, t, n) {
			let r = Array(t.length * n);
			for (let i = 0; i < t.length; i++) {
				let a = t[i];
				for (let t = 0; t < n; t++) r[i * n + t] = e[a * n + t];
			}
			return r;
		}
		_computeVertexNormals(e, t) {
			let n = e.length / 3, r = new Float32Array(n * 3);
			for (let n = 0; n < t.length; n += 3) {
				let i = t[n], a = t[n + 1], o = t[n + 2], s = e[i * 3], c = e[i * 3 + 1], l = e[i * 3 + 2], u = e[a * 3], d = e[a * 3 + 1], f = e[a * 3 + 2], p = e[o * 3], m = e[o * 3 + 1], h = e[o * 3 + 2], g = u - s, _ = d - c, v = f - l, y = p - s, b = m - c, x = h - l, S = _ * x - v * b, C = v * y - g * x, w = g * b - _ * y;
				r[i * 3] += S, r[i * 3 + 1] += C, r[i * 3 + 2] += w, r[a * 3] += S, r[a * 3 + 1] += C, r[a * 3 + 2] += w, r[o * 3] += S, r[o * 3 + 1] += C, r[o * 3 + 2] += w;
			}
			for (let e = 0; e < n; e++) {
				let t = r[e * 3], n = r[e * 3 + 1], i = r[e * 3 + 2], a = Math.sqrt(t * t + n * n + i * i);
				a > 0 && (r[e * 3] /= a, r[e * 3 + 1] /= a, r[e * 3 + 2] /= a);
			}
			return r;
		}
		_getMaterialPath(e, t) {
			let n = null, r = t[`material:binding`];
			return r && (n = Array.isArray(r) ? r[0] : r), n ||= this._getMaterialBindingTarget(e), n;
		}
		_buildMaterial(e, t) {
			let n = new qu(), r = null, i = t[`material:binding`];
			if (i && (r = Array.isArray(i) ? i[0] : i), r ||= this._getMaterialBindingTarget(e), !r) {
				let t = [], n = e + `/`;
				for (let e in this.specsByPath) {
					if (!e.startsWith(n) || !e.endsWith(`.material:binding`)) continue;
					let r = this.specsByPath[e];
					if (!r) continue;
					let i = r.fields.targetPaths;
					i && i.length > 0 && t.push(i[0]);
				}
				t.length > 0 && (r = this._pickBestMaterial(t));
			}
			if (!r) {
				let t = `/` + e.split(`/`)[1], n = this.materialsByRoot.get(t);
				if (n) {
					for (let e of n) if (e.startsWith(t + `/Looks/`) || e.startsWith(t + `/Materials/`)) {
						r = e;
						break;
					}
				}
			}
			return r && this._applyMaterial(n, r), n;
		}
		_buildMaterialForPath(e) {
			let t = new qu();
			return e && this._applyMaterial(t, e), t;
		}
		_applyMaterialBinding(e, t) {
			let n = this._getMaterialBindingTarget(t);
			if (!n) return;
			n = String(n).replace(/^<|>$/g, ``);
			let r = new qu();
			r.flatShading = e.geometry.hasAttribute(`normal`) === !1, this._applyMaterial(r, n), e.material = r;
		}
		_pickBestMaterial(e) {
			for (let t of e) {
				let e = this.shadersByMaterialPath.get(t);
				if (e) for (let n of e) {
					let e = this._getAttributes(n);
					if (e[`info:id`] === `UsdUVTexture` && e[`inputs:file`]) return t;
				}
			}
			return e[0];
		}
		_applyMaterial(e, t) {
			if (!this.specsByPath[t]) return;
			let n = this.shadersByMaterialPath.get(t);
			if (n) for (let t of n) {
				let n = this.specsByPath[t];
				if (!n) continue;
				let r = this._getAttributes(t)[`info:id`] || n.fields[`info:id`];
				r === `UsdPreviewSurface` || r === `ND_UsdPreviewSurface_surfaceshader` ? this._applyPreviewSurface(e, t) : r === `arnold:openpbr_surface` && this._applyOpenPBRSurface(e, t);
			}
		}
		_applyTextureOrValue(e, t, n, r, i, a, o, s) {
			let c = t + `.` + r, l = this.specsByPath[c];
			if (l && l.fields.connectionPaths && l.fields.connectionPaths.length > 0) {
				let t = s === this._getTextureFromOpenPBRConnection ? l.fields.connectionPaths : [l.fields.connectionPaths[0]];
				for (let n of t) {
					let t = s.call(this, n);
					if (t) return t.colorSpace = a, e[i] = t, !0;
				}
			}
			return n[r] !== void 0 && o && o(n[r]), !1;
		}
		_applyPreviewSurface(e, t) {
			let n = this._getAttributes(t);
			e.roughness = .5;
			let r = (r, i, a, o) => this._applyTextureOrValue(e, t, n, r, i, a, o, this._getTextureFromConnection), i = (e) => {
				let n = t + `.` + e;
				return this.specsByPath[n];
			};
			if (r(`inputs:diffuseColor`, `map`, "srgb", (t) => {
				Array.isArray(t) && t.length >= 3 && e.color.setRGB(t[0], t[1], t[2], "srgb-linear");
			}), e.map && e.map.userData.scale) {
				let t = e.map.userData.scale;
				Array.isArray(t) && t.length >= 3 && e.color.setRGB(t[0], t[1], t[2], "srgb-linear");
			}
			if (r(`inputs:emissiveColor`, `emissiveMap`, "srgb", (t) => {
				Array.isArray(t) && t.length >= 3 && e.emissive.setRGB(t[0], t[1], t[2], "srgb-linear");
			}), e.emissiveMap) {
				if (e.emissiveMap.userData.scale) {
					let t = e.emissiveMap.userData.scale;
					Array.isArray(t) && t.length >= 3 && e.emissive.setRGB(t[0], t[1], t[2], "srgb-linear");
				} else e.emissive.set(16777215);
			}
			if (r(`inputs:normal`, `normalMap`, "", null), e.normalMap && e.normalMap.userData.scale) {
				let t = e.normalMap.userData.scale;
				e.normalScale.set(t[0] / 2, t[1] / 2);
			}
			if (r(`inputs:roughness`, `roughnessMap`, "", (t) => {
				e.roughness = t;
			}) && (e.roughness = 1), r(`inputs:metallic`, `metalnessMap`, "", (t) => {
				e.metalness = t;
			}) && (e.metalness = 1), r(`inputs:occlusion`, `aoMap`, "", null), n[`inputs:ior`] !== void 0 && (e.ior = n[`inputs:ior`]), r(`inputs:specularColor`, `specularColorMap`, "srgb", (t) => {
				Array.isArray(t) && t.length >= 3 && e.specularColor.setRGB(t[0], t[1], t[2], "srgb-linear");
			}), e.specularColorMap && e.specularColorMap.userData.scale) {
				let t = e.specularColorMap.userData.scale;
				Array.isArray(t) && t.length >= 3 && e.specularColor.setRGB(t[0], t[1], t[2], "srgb-linear");
			}
			n[`inputs:clearcoat`] !== void 0 && (e.clearcoat = n[`inputs:clearcoat`]), n[`inputs:clearcoatRoughness`] !== void 0 && (e.clearcoatRoughness = n[`inputs:clearcoatRoughness`]);
			let a = n[`inputs:opacityThreshold`] === void 0 ? 0 : n[`inputs:opacityThreshold`];
			if (i(`inputs:opacity`)?.fields?.connectionPaths?.length > 0) a > 0 ? (e.alphaTest = a, e.transparent = !1) : e.transparent = !0;
			else {
				let t = n[`inputs:opacity`] === void 0 ? 1 : n[`inputs:opacity`];
				t < 1 && (e.transparent = !0, e.opacity = t);
			}
		}
		_applyOpenPBRSurface(e, t) {
			let n = this._getAttributes(t), r = (r, i, a, o) => this._applyTextureOrValue(e, t, n, r, i, a, o, this._getTextureFromOpenPBRConnection);
			if (r(`inputs:base_color`, `map`, "srgb", (t) => {
				Array.isArray(t) && t.length >= 3 && e.color.setRGB(t[0], t[1], t[2], "srgb-linear");
			}), e.map && e.map.userData.scale) {
				let t = e.map.userData.scale;
				Array.isArray(t) && t.length >= 3 && e.color.setRGB(t[0], t[1], t[2], "srgb-linear");
			}
			r(`inputs:base_metalness`, `metalnessMap`, "", (t) => {
				typeof t == `number` && (e.metalness = t);
			}), r(`inputs:specular_roughness`, `roughnessMap`, "", (t) => {
				typeof t == `number` && (e.roughness = t);
			});
			let i = r(`inputs:emission_color`, `emissiveMap`, Sn, (t) => {
				Array.isArray(t) && t.length >= 3 && e.emissive.setRGB(t[0], t[1], t[2], "srgb-linear");
			}), a = n[`inputs:emission_luminance`];
			a !== void 0 && a > 0 && (i ? e.emissiveIntensity = a : e.emissive.multiplyScalar(a));
			let o = n[`inputs:transmission_weight`];
			if (o !== void 0 && o > 0) {
				e.transmission = o;
				let t = n[`inputs:transmission_depth`];
				t !== void 0 && (e.thickness = t);
				let r = n[`inputs:transmission_color`];
				r !== void 0 && Array.isArray(r) && (e.attenuationColor.setRGB(r[0], r[1], r[2], "srgb-linear"), e.attenuationDistance = t || 1);
			}
			let s = n[`inputs:geometry_opacity`];
			s !== void 0 && s < 1 && (e.opacity = s, e.transparent = !0);
			let c = n[`inputs:specular_ior`];
			c !== void 0 && (e.ior = c);
			let l = n[`inputs:coat_weight`];
			if (l !== void 0 && l > 0) {
				e.clearcoat = l;
				let t = n[`inputs:coat_roughness`];
				t !== void 0 && (e.clearcoatRoughness = t);
			}
			let u = n[`inputs:thin_film_weight`];
			if (u !== void 0 && u > 0) {
				e.iridescence = u;
				let t = n[`inputs:thin_film_ior`];
				t !== void 0 && (e.iridescenceIOR = t);
				let r = n[`inputs:thin_film_thickness`];
				if (r !== void 0) {
					let t = r * 1e3;
					e.iridescenceThicknessMinimum = t, e.iridescenceThicknessMaximum = t;
				}
			}
			let d = n[`inputs:specular_weight`];
			d !== void 0 && (e.specularIntensity = d);
			let f = n[`inputs:specular_color`];
			f !== void 0 && Array.isArray(f) && e.specularColor.setRGB(f[0], f[1], f[2], "srgb-linear");
			let p = n[`inputs:specular_roughness_anisotropy`];
			p !== void 0 && p > 0 && (e.anisotropy = p), r(`inputs:geometry_normal`, `normalMap`, "", null);
		}
		_getTextureFromOpenPBRConnection(e) {
			let t = e.replace(/<|>/g, ``), n = t.split(`.`)[0], r = this.specsByPath[n];
			if (!r) return null;
			let i = this._getAttributes(n), a = i[`info:id`] || r.fields[`info:id`];
			if (r.fields.typeName === `NodeGraph`) {
				let e = t.split(`.`)[1], r = n + `.` + e, i = this.specsByPath[r];
				return i?.fields?.connectionPaths?.length > 0 ? this._getTextureFromOpenPBRConnection(i.fields.connectionPaths[0]) : null;
			}
			if (a === `arnold:image`) {
				let e = i[`inputs:filename`];
				return e ? this._loadTextureFromPath(e) : null;
			}
			if (a && a.startsWith(`ND_image_`)) {
				let e = i[`inputs:file`];
				return e ? this._loadTextureFromPath(e) : null;
			}
			if (a === `MayaND_fileTexture_color4`) {
				let e = n + `.inputs:inColor`, t = this.specsByPath[e];
				return t?.fields?.connectionPaths?.length > 0 ? this._getTextureFromOpenPBRConnection(t.fields.connectionPaths[0]) : null;
			}
			if (a && a.startsWith(`ND_convert_`)) {
				let e = n + `.inputs:in`, t = this.specsByPath[e];
				return t?.fields?.connectionPaths?.length > 0 ? this._getTextureFromOpenPBRConnection(t.fields.connectionPaths[0]) : null;
			}
			if (a === `arnold:bump2d`) {
				let e = n + `.inputs:bump_map`, t = this.specsByPath[e];
				return t?.fields?.connectionPaths?.length > 0 ? this._getTextureFromOpenPBRConnection(t.fields.connectionPaths[0]) : null;
			}
			if (a === `arnold:color_correct`) {
				let e = n + `.inputs:input`, t = this.specsByPath[e];
				return t?.fields?.connectionPaths?.length > 0 ? this._getTextureFromOpenPBRConnection(t.fields.connectionPaths[0]) : null;
			}
			let o = n.substring(0, n.lastIndexOf(`/`));
			if (o) {
				let e = this.specsByPath[o];
				if (e) {
					let t = this._getAttributes(o);
					if ((t[`info:id`] || e.fields[`info:id`]) === `arnold:image`) {
						let e = t[`inputs:filename`];
						if (e) return this._loadTextureFromPath(e);
					}
				}
			}
			return null;
		}
		_loadTextureFromPath(e) {
			if (!e) return null;
			if (this.textureCache[e]) return this.textureCache[e];
			let t = this._loadTexture(e, null, null);
			return t && (this.textureCache[e] = t), t;
		}
		_getTextureFromConnection(e) {
			let t = e.split(`.`)[0], n = this.specsByPath[t];
			if (!n) return null;
			let r = this._getAttributes(t);
			if ((r[`info:id`] || n.fields[`info:id`]) !== `UsdUVTexture`) return null;
			let i = r[`inputs:file`];
			if (!i) return null;
			let a = null, o = 0, s = t + `.inputs:st`, c = this.specsByPath[s];
			if (c?.fields?.connectionPaths?.length > 0) {
				let e = c.fields.connectionPaths[0].replace(/<|>/g, ``).split(`.`)[0], t = this.specsByPath[e];
				if (t) {
					let n = this._getAttributes(e), r = n[`info:id`] || t.fields[`info:id`];
					if (r === `UsdTransform2d`) {
						a = n;
						let t = e + `.inputs:in`, r = this.specsByPath[t];
						if (r?.fields?.connectionPaths?.length > 0) {
							let e = r.fields.connectionPaths[0].replace(/<|>/g, ``).split(`.`)[0], t = this._getAttributes(e)[`inputs:varname`];
							t === `st1` ? o = 1 : t === `st2` && (o = 2);
						}
					} else if (r === `UsdPrimvarReader_float2`) {
						let e = n[`inputs:varname`];
						e === `st1` ? o = 1 : e === `st2` && (o = 2);
					}
				}
			}
			let l = r[`inputs:scale`], u = r[`inputs:bias`], d = i;
			if (l && (d += `:s` + l.join(`,`)), u && (d += `:b` + u.join(`,`)), this.textureCache[d]) return this.textureCache[d];
			let f = this._loadTexture(i, r, a);
			return f && (l && (f.userData.scale = l), u && (f.userData.bias = u), o !== 0 && (f.channel = o), this.textureCache[d] = f), f;
		}
		_applyTextureTransforms(e, t) {
			if (!t) return;
			let n = t[`inputs:scale`];
			n && Array.isArray(n) && n.length >= 2 && e.repeat.set(n[0], n[1]);
			let r = t[`inputs:translation`];
			r && Array.isArray(r) && r.length >= 2 && e.offset.set(r[0], r[1]);
			let i = t[`inputs:rotation`];
			typeof i == `number` && (e.rotation = i * Math.PI / 180);
		}
		_loadTexture(e, t, n) {
			let r = e;
			r.startsWith(`@`) && (r = r.slice(1)), r.endsWith(`@`) && (r = r.slice(0, -1));
			let i = this._resolveFilePath(r), a = this.assets[i];
			if (a ||= this.assets[r], !a) {
				let e = r.split(`/`).pop();
				for (let r in this.assets) if (r.endsWith(e) || r.endsWith(`/` + e)) return this._createTextureFromData(this.assets[r], t, n);
				return this.basePath ? this._createTextureFromData(i, t, n) : this.manager ? this._createTextureFromData(e, t, n) : (console.warn(`USDLoader: Texture not found:`, r), null);
			}
			return this._createTextureFromData(a, t, n);
		}
		_createTextureFromData(e, t, n) {
			if (!e) return null;
			let r = this, i = new z$4(), a;
			if (typeof e == `string`) a = e;
			else if (e instanceof Uint8Array || e instanceof ArrayBuffer) {
				let t = new Blob([e]);
				a = URL.createObjectURL(t);
			} else return null;
			return this.texturePromises.push(new Promise((o) => {
				this.imageLoader.load(a, function(s) {
					i.image = s, t && (i.wrapS = r._getWrapMode(t[`inputs:wrapS`]), i.wrapT = r._getWrapMode(t[`inputs:wrapT`])), r._applyTextureTransforms(i, n), i.needsUpdate = !0, typeof e != `string` && URL.revokeObjectURL(a), o();
				}, void 0, function() {
					console.warn(`USDLoader: Failed to load texture:`, a), typeof e != `string` && URL.revokeObjectURL(a), o();
				});
			})), i;
		}
		_getWrapMode(e) {
			return e === `repeat` ? Pe : e === `mirror` ? Ie$1 : e === `clamp` ? Fe$1 : Pe;
		}
		_buildSkeleton(e) {
			let t = this._getAttributes(e), n = t.joints;
			if (!n || n.length === 0) return null;
			let r = t.bindTransforms, i = t.restTransforms, a = this._flattenMatrixArray(r, n.length), o = this._flattenMatrixArray(i, n.length), s = [], c = {}, l = [];
			for (let e = 0; e < n.length; e++) {
				let t = n[e], r = t.split(`/`).pop(), i = new Ds();
				if (i.name = r, s.push(i), c[t] = {
					bone: i,
					index: e
				}, a && a.length >= (e + 1) * 16) {
					let t = new V$5(), n = a.slice(e * 16, (e + 1) * 16);
					t.set(n[0], n[4], n[8], n[12], n[1], n[5], n[9], n[13], n[2], n[6], n[10], n[14], n[3], n[7], n[11], n[15]);
					let r = t.clone().invert();
					l.push(r);
				} else l.push(new V$5());
			}
			for (let e = 0; e < n.length; e++) {
				let t = n[e].split(`/`);
				if (t.length > 1) {
					let n = c[t.slice(0, -1).join(`/`)];
					n && n.bone.add(s[e]);
				}
			}
			if (o && o.length >= n.length * 16) for (let e = 0; e < n.length; e++) {
				let t = new V$5(), n = o.slice(e * 16, (e + 1) * 16);
				t.set(n[0], n[4], n[8], n[12], n[1], n[5], n[9], n[13], n[2], n[6], n[10], n[14], n[3], n[7], n[11], n[15]), t.decompose(s[e].position, s[e].quaternion, s[e].scale);
			}
			let u = s.filter((e) => !e.parent || !e.parent.isBone), d = this.specsByPath[e + `.skel:animationSource`], f = null;
			return d && d.fields.targetPaths && d.fields.targetPaths.length > 0 && (f = d.fields.targetPaths[0]), {
				skeleton: new js(s, l),
				joints: n,
				rootBones: u,
				animationPath: f,
				path: e
			};
		}
		_bindSkeletons() {
			for (let e of this.skinnedMeshes) {
				let { mesh: t, skeletonPath: n, localJoints: r, geomBindTransform: i } = e, a = null;
				if (n && this.skeletons[n] && (a = this.skeletons[n]), !a) {
					for (let e in this.skeletons) if (n && (n.includes(e) || e.includes(n))) {
						a = this.skeletons[e];
						break;
					}
				}
				if (!a) {
					let e = Object.keys(this.skeletons);
					e.length > 0 && (a = this.skeletons[e[0]]);
				}
				if (!a) {
					console.warn(`USDComposer: No skeleton found for skinned mesh`, t.name);
					continue;
				}
				let { skeleton: o, rootBones: s, joints: c } = a;
				if (r && r.length > 0) {
					let e = t.geometry.attributes.skinIndex;
					if (e) {
						let t = [];
						for (let e = 0; e < r.length; e++) {
							let n = r[e], i = c.indexOf(n);
							t[e] = i >= 0 ? i : 0;
						}
						let n = e.array;
						for (let e = 0; e < n.length; e++) {
							let r = n[e];
							r < t.length && (n[e] = t[r]);
						}
					}
				}
				for (let e of s) t.add(e);
				let l = new V$5();
				if (i && i.length === 16) {
					let e = i;
					l.set(e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14], e[3], e[7], e[11], e[15]);
				}
				t.bind(o, l);
			}
		}
		_buildAnimations() {
			let t = [];
			for (let e in this.specsByPath) {
				let n = this.specsByPath[e];
				if (n.specType !== B$1.Prim || n.fields.typeName !== `SkelAnimation`) continue;
				let r = this._buildAnimationClip(e);
				r && t.push(r);
			}
			let n = this._buildTransformAnimations();
			return n.length > 0 && t.push(new Od(`TransformAnimation`, -1, n)), t;
		}
		_buildTransformAnimations() {
			let e = [];
			for (let t in this.specsByPath) {
				let n = this.specsByPath[t];
				if (n.specType !== B$1.Prim) continue;
				let r = n.fields?.typeName;
				if (r !== `Xform` && r !== `Scope` && r !== `Mesh`) continue;
				let i = t.split(`/`).pop(), a = t + `.xformOp:orient`, o = this.specsByPath[a];
				if (o?.fields?.timeSamples) {
					let { times: t, values: n } = o.fields.timeSamples, r = [], a = [];
					for (let e = 0; e < t.length; e++) {
						r.push(t[e] / this.fps);
						let i = n[e];
						a.push(i[0], i[1], i[2], i[3]);
					}
					r.length > 0 && e.push(new Td(i + `.quaternion`, new Float32Array(r), new Float32Array(a)));
				}
				let s = t + `.xformOp:rotateXYZ`, c = this.specsByPath[s];
				if (c?.fields?.timeSamples) {
					let { times: t, values: n } = c.fields.timeSamples, r = [], a = [], o = new Hi(), s = new ci();
					for (let e = 0; e < t.length; e++) {
						r.push(t[e] / this.fps);
						let i = n[e];
						o.set(i[0] * Math.PI / 180, i[1] * Math.PI / 180, i[2] * Math.PI / 180, `ZYX`), s.setFromEuler(o), a.push(s.x, s.y, s.z, s.w);
					}
					r.length > 0 && e.push(new Td(i + `.quaternion`, new Float32Array(r), new Float32Array(a)));
				}
				let l = t + `.xformOp:translate`, d = this.specsByPath[l];
				if (d?.fields?.timeSamples) {
					let { times: t, values: n } = d.fields.timeSamples, r = [], a = [];
					for (let e = 0; e < t.length; e++) {
						r.push(t[e] / this.fps);
						let i = n[e];
						a.push(i[0], i[1], i[2]);
					}
					r.length > 0 && e.push(new Dd(i + `.position`, new Float32Array(r), new Float32Array(a)));
				}
				let f = t + `.xformOp:scale`, p = this.specsByPath[f];
				if (p?.fields?.timeSamples) {
					let { times: t, values: n } = p.fields.timeSamples, r = [], a = [];
					for (let e = 0; e < t.length; e++) {
						r.push(t[e] / this.fps);
						let i = n[e];
						a.push(i[0], i[1], i[2]);
					}
					r.length > 0 && e.push(new Dd(i + `.scale`, new Float32Array(r), new Float32Array(a)));
				}
				let m = n.fields?.properties || [];
				for (let n of m) {
					if (!n.startsWith(`xformOp:transform`)) continue;
					let r = t + `.` + n, a = this.specsByPath[r];
					if (!a?.fields?.timeSamples) continue;
					let { times: o, values: s } = a.fields.timeSamples, c = [], l = [], u = [], d = [], f = [], p = [], m = new V$5(), g = new R$3(), _ = new ci(), v = new R$3();
					for (let e = 0; e < o.length; e++) {
						let t = s[e];
						if (!t || t.length < 16) continue;
						let n = o[e] / this.fps;
						m.set(t[0], t[4], t[8], t[12], t[1], t[5], t[9], t[13], t[2], t[6], t[10], t[14], t[3], t[7], t[11], t[15]), m.decompose(g, _, v), c.push(n), l.push(g.x, g.y, g.z), u.push(n), d.push(_.x, _.y, _.z, _.w), f.push(n), p.push(v.x, v.y, v.z);
					}
					c.length > 0 && (e.push(new Dd(i + `.position`, new Float32Array(c), new Float32Array(l))), e.push(new Td(i + `.quaternion`, new Float32Array(u), new Float32Array(d))), e.push(new Dd(i + `.scale`, new Float32Array(f), new Float32Array(p))));
					break;
				}
			}
			return e;
		}
		_buildAnimationClip(t) {
			let n = this._getAttributes(t).joints;
			if (!n || n.length === 0) return null;
			let r = [], i = this._getTimeSampledAttribute(t, `rotations`);
			if (i && i.times && i.values) {
				let { times: e, values: t } = i;
				for (let i = 0; i < n.length; i++) {
					let a = n[i].split(`/`).pop(), o = [], s = [];
					for (let n = 0; n < e.length; n++) {
						let r = t[n];
						if (!r || r.length < (i + 1) * 4) continue;
						o.push(e[n] / this.fps);
						let a = r[i * 4 + 0], c = r[i * 4 + 1], l = r[i * 4 + 2], u = r[i * 4 + 3];
						s.push(a, c, l, u);
					}
					o.length > 0 && r.push(new Td(a + `.quaternion`, new Float32Array(o), new Float32Array(s)));
				}
			}
			let a = this._getTimeSampledAttribute(t, `translations`);
			if (a && a.times && a.values) {
				let { times: e, values: t } = a;
				for (let i = 0; i < n.length; i++) {
					let a = n[i].split(`/`).pop(), o = [], s = [];
					for (let n = 0; n < e.length; n++) {
						let r = t[n];
						!r || r.length < (i + 1) * 3 || (o.push(e[n] / this.fps), s.push(r[i * 3 + 0], r[i * 3 + 1], r[i * 3 + 2]));
					}
					o.length > 0 && r.push(new Dd(a + `.position`, new Float32Array(o), new Float32Array(s)));
				}
			}
			let o = this._getTimeSampledAttribute(t, `scales`);
			if (o && o.times && o.values) {
				let { times: e, values: t } = o;
				for (let i = 0; i < n.length; i++) {
					let a = n[i].split(`/`).pop(), o = [], s = [];
					for (let n = 0; n < e.length; n++) {
						let r = t[n];
						!r || r.length < (i + 1) * 3 || (o.push(e[n] / this.fps), s.push(r[i * 3 + 0], r[i * 3 + 1], r[i * 3 + 2]));
					}
					o.length > 0 && r.push(new Dd(a + `.scale`, new Float32Array(o), new Float32Array(s)));
				}
			}
			if (r.length === 0) return null;
			return new Od(t.split(`/`).pop(), -1, r);
		}
		_getTimeSampledAttribute(e, t) {
			let n = e + `.` + t, r = this.specsByPath[n];
			if (r && r.fields.timeSamples) {
				let e = r.fields.timeSamples;
				if (e.times && e.values) return e;
			}
			return null;
		}
		_flattenMatrixArray(e, t) {
			if (!e || e.length === 0) return null;
			if (typeof e[0] == `number`) return e;
			let n = [];
			for (let r = 0; r < t; r++) for (let t = 0; t < 4; t++) {
				let i = e[r * 4 + t];
				i && i.length === 4 ? n.push(i[0], i[1], i[2], i[3]) : n.push(+(t === 0), +(t === 1), +(t === 2), +(t === 3));
			}
			return n;
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/USDLoader.js
	var s = class extends Fd {
		constructor(e) {
			super(e);
		}
		load(t, r, i, a) {
			let o = this, s = o.path === `` ? bf.extractUrlBase(t) : o.path, c = new Rd(o.manager);
			c.setPriority(o.priority), c.setCache(o.cache), c.setPath(o.path), c.setResponseType(`arraybuffer`), c.setRequestHeader(o.requestHeader), c.setWithCredentials(o.withCredentials), c.load(t, function(e) {
				try {
					o.parse(e, s, r, a);
				} catch (e) {
					a ? a(e) : console.error(e), o.manager.itemError(t);
				}
			}, i, a);
		}
		parse(e, t = ``, n, s) {
			let c = new a$1(), l = new u(), u$4 = new TextDecoder();
			function d(e) {
				return e instanceof ArrayBuffer ? e : e.byteOffset === 0 && e.byteLength === e.buffer.byteLength ? e.buffer : e.buffer.slice(e.byteOffset, e.byteOffset + e.byteLength);
			}
			function f(e) {
				let t = e.lastIndexOf(`.`);
				return t < 0 || e.lastIndexOf(`/`) > t ? `` : e.slice(t + 1).toLowerCase();
			}
			function p(e) {
				let t = {};
				for (let n in e) {
					let r = e[n], i = f(n);
					i === `png` || i === `jpg` || i === `jpeg` || i === `avif` ? t[n] = r : (i === `usd` || i === `usda` || i === `usdc`) && (t[n] = m(r) ? l.parseData(d(r)) : c.parseData(u$4.decode(r)));
				}
				return t;
			}
			function m(e) {
				let t = new Uint8Array([
					80,
					88,
					82,
					45,
					85,
					83,
					68,
					67
				]), n = e instanceof Uint8Array ? e : new Uint8Array(e);
				if (n.byteLength < t.length) return !1;
				for (let e = 0; e < t.length; e++) if (n[e] !== t[e]) return !1;
				return !0;
			}
			function h(e) {
				let t = Object.keys(e);
				if (t.length < 1) return {
					file: void 0,
					filename: ``,
					basePath: ``
				};
				let n = t[0], r = f(n), i = !1, a = n.lastIndexOf(`/`), o = a >= 0 ? n.slice(0, a) : ``;
				if (r === `usda`) return {
					file: e[n],
					filename: n,
					basePath: o
				};
				if (r === `usdc`) i = !0;
				else if (r === `usd`) {
					if (m(e[n])) i = !0;
					else return {
						file: e[n],
						filename: n,
						basePath: o
					};
				}
				return i ? {
					file: e[n],
					filename: n,
					basePath: o
				} : {
					file: void 0,
					filename: ``,
					basePath: ``
				};
			}
			let g = this, _ = (e, t) => (n && Promise.all(e.texturePromises).then(() => n(t)).catch((e) => s ? s(e) : console.error(e)), t);
			if (typeof e == `string`) {
				let n = new H(g.manager);
				n.imageLoader.setCrossOrigin(g.crossOrigin), n.imageLoader.setPriority(g.priority), n.imageLoader.setCache(g.cache);
				let r = c.parseData(e);
				return _(n, n.compose(r, {}, {}, t));
			}
			if (m(e)) {
				let n = new H(g.manager);
				n.imageLoader.setCrossOrigin(g.crossOrigin), n.imageLoader.setPriority(g.priority), n.imageLoader.setCache(g.cache);
				let r = l.parseData(d(e));
				return _(n, n.compose(r, {}, {}, t));
			}
			let v = new Uint8Array(e);
			if (v[0] === 80 && v[1] === 75) {
				let e = unzipSync(v), t = p(e), { file: n, filename: i, basePath: a } = h(e);
				if (!n) throw Error(`THREE.USDLoader: Invalid USDZ package. The first ZIP entry must be a USD layer (.usd/.usda/.usdc).`);
				let s = new H(g.manager);
				s.imageLoader.setCrossOrigin(g.crossOrigin), s.imageLoader.setPriority(g.priority), s.imageLoader.setCache(g.cache);
				let c = t[i];
				if (!c) throw Error(`THREE.USDLoader: Failed to parse root layer "` + i + `".`);
				return _(s, s.compose(c, t, {}, a));
			}
			let y = new H(g.manager);
			y.imageLoader.setCrossOrigin(g.crossOrigin), y.imageLoader.setPriority(g.priority), y.imageLoader.setCache(g.cache);
			let b = u$4.decode(v), x = c.parseData(b);
			return _(y, y.compose(x, {}, {}, t));
		}
	};
	// node_modules/.pnpm/three@0.188.0/node_modules/three/examples/jsm/loaders/VOXLoader.js
	function m(e, t) {
		let n = e.getUint32(t, !0);
		t += 4;
		let r = ``;
		for (let i = 0; i < n; i++) r += String.fromCharCode(e.getUint8(t++));
		return {
			value: r,
			size: 4 + n
		};
	}
	function h(e, t) {
		let n = {}, r = e.getUint32(t, !0);
		t += 4;
		let i = 4;
		for (let a = 0; a < r; a++) {
			let r = m(e, t);
			t += r.size, i += r.size;
			let a = m(e, t);
			t += a.size, i += a.size, n[r.value] = a.value;
		}
		return {
			value: n,
			size: i
		};
	}
	function g(e) {
		let t = e & 3, n = e >> 2 & 3, r = e >> 4 & 1 ? -1 : 1, i = e >> 5 & 1 ? -1 : 1, a = e >> 6 & 1 ? -1 : 1, o = 3 - t - n, s = [
			[
				0,
				0,
				0
			],
			[
				0,
				0,
				0
			],
			[
				0,
				0,
				0
			]
		];
		s[0][t] = r, s[1][n] = i, s[2][o] = a;
		let l = new V$5();
		return l.set(s[0][0], s[0][2], -s[0][1], 0, s[2][0], s[2][2], -s[2][1], 0, -s[1][0], -s[1][2], s[1][1], 0, 0, 0, 0, 1), l;
	}
	function _(e, t) {
		if (t.attributes._name && (e.name = t.attributes._name), t.frames.length > 0) {
			let n = t.frames[0];
			n.rotation && e.applyMatrix4(n.rotation), n.translation && e.position.set(n.translation.x, n.translation.z, -n.translation.y);
		}
	}
	function v(e, t, n) {
		let r = t[e];
		if (r.type === `transform`) {
			let e = t[r.childNodeId], i = r.frames[0], o = i && (i.rotation || i.translation);
			if (e.type === `shape` && e.models.length === 1) {
				let t = n[e.models[0].modelId], i = b(t);
				return _(i, r), i;
			}
			if (!o) {
				let e = v(r.childNodeId, t, n);
				return e && r.attributes._name && (e.name = r.attributes._name), e;
			}
			let s = new sa();
			_(s, r);
			let c = v(r.childNodeId, t, n);
			return c && s.add(c), s;
		}
		if (r.type === `group`) {
			let e = new sa();
			for (let i of r.childIds) {
				let r = v(i, t, n);
				r && e.add(r);
			}
			return e;
		}
		if (r.type === `shape`) {
			if (r.models.length === 1) {
				let e = n[r.models[0].modelId];
				return b(e);
			}
			let e = new sa();
			for (let t of r.models) {
				let r = n[t.modelId];
				e.add(b(r));
			}
			return e;
		}
		return null;
	}
	var y = class extends Fd {
		load(e, t, n, i) {
			let a = this, o = new Rd(a.manager);
			o.setPriority(a.priority), o.setCache(a.cache), o.setPath(a.path), o.setResponseType(`arraybuffer`), o.setRequestHeader(a.requestHeader), o.setWithCredentials(a.withCredentials), o.load(e, function(n) {
				try {
					t(a.parse(n));
				} catch (t) {
					i ? i(t) : console.error(t), a.manager.itemError(e);
				}
			}, n, i);
		}
		parse(e) {
			let t = new DataView(e), n = t.getUint32(0, !0), r = t.getUint32(4, !0);
			if (n !== 542658390) {
				console.error(`THREE.VOXLoader: Invalid VOX file.`);
				return;
			}
			if (r !== 150 && r !== 200) {
				console.error(`THREE.VOXLoader: Invalid VOX file. Unsupported version:`, r);
				return;
			}
			let i = [
				0,
				4294967295,
				4291624959,
				4288282623,
				4284940287,
				4281597951,
				4278255615,
				4294954239,
				4291611903,
				4288269567,
				4284927231,
				4281584895,
				4278242559,
				4294941183,
				4291598847,
				4288256511,
				4284914175,
				4281571839,
				4278229503,
				4294928127,
				4291585791,
				4288243455,
				4284901119,
				4281558783,
				4278216447,
				4294915071,
				4291572735,
				4288230399,
				4284888063,
				4281545727,
				4278203391,
				4294902015,
				4291559679,
				4288217343,
				4284875007,
				4281532671,
				4278190335,
				4294967244,
				4291624908,
				4288282572,
				4284940236,
				4281597900,
				4278255564,
				4294954188,
				4291611852,
				4288269516,
				4284927180,
				4281584844,
				4278242508,
				4294941132,
				4291598796,
				4288256460,
				4284914124,
				4281571788,
				4278229452,
				4294928076,
				4291585740,
				4288243404,
				4284901068,
				4281558732,
				4278216396,
				4294915020,
				4291572684,
				4288230348,
				4284888012,
				4281545676,
				4278203340,
				4294901964,
				4291559628,
				4288217292,
				4284874956,
				4281532620,
				4278190284,
				4294967193,
				4291624857,
				4288282521,
				4284940185,
				4281597849,
				4278255513,
				4294954137,
				4291611801,
				4288269465,
				4284927129,
				4281584793,
				4278242457,
				4294941081,
				4291598745,
				4288256409,
				4284914073,
				4281571737,
				4278229401,
				4294928025,
				4291585689,
				4288243353,
				4284901017,
				4281558681,
				4278216345,
				4294914969,
				4291572633,
				4288230297,
				4284887961,
				4281545625,
				4278203289,
				4294901913,
				4291559577,
				4288217241,
				4284874905,
				4281532569,
				4278190233,
				4294967142,
				4291624806,
				4288282470,
				4284940134,
				4281597798,
				4278255462,
				4294954086,
				4291611750,
				4288269414,
				4284927078,
				4281584742,
				4278242406,
				4294941030,
				4291598694,
				4288256358,
				4284914022,
				4281571686,
				4278229350,
				4294927974,
				4291585638,
				4288243302,
				4284900966,
				4281558630,
				4278216294,
				4294914918,
				4291572582,
				4288230246,
				4284887910,
				4281545574,
				4278203238,
				4294901862,
				4291559526,
				4288217190,
				4284874854,
				4281532518,
				4278190182,
				4294967091,
				4291624755,
				4288282419,
				4284940083,
				4281597747,
				4278255411,
				4294954035,
				4291611699,
				4288269363,
				4284927027,
				4281584691,
				4278242355,
				4294940979,
				4291598643,
				4288256307,
				4284913971,
				4281571635,
				4278229299,
				4294927923,
				4291585587,
				4288243251,
				4284900915,
				4281558579,
				4278216243,
				4294914867,
				4291572531,
				4288230195,
				4284887859,
				4281545523,
				4278203187,
				4294901811,
				4291559475,
				4288217139,
				4284874803,
				4281532467,
				4278190131,
				4294967040,
				4291624704,
				4288282368,
				4284940032,
				4281597696,
				4278255360,
				4294953984,
				4291611648,
				4288269312,
				4284926976,
				4281584640,
				4278242304,
				4294940928,
				4291598592,
				4288256256,
				4284913920,
				4281571584,
				4278229248,
				4294927872,
				4291585536,
				4288243200,
				4284900864,
				4281558528,
				4278216192,
				4294914816,
				4291572480,
				4288230144,
				4284887808,
				4281545472,
				4278203136,
				4294901760,
				4291559424,
				4288217088,
				4284874752,
				4281532416,
				4278190318,
				4278190301,
				4278190267,
				4278190250,
				4278190216,
				4278190199,
				4278190165,
				4278190148,
				4278190114,
				4278190097,
				4278251008,
				4278246656,
				4278237952,
				4278233600,
				4278224896,
				4278220544,
				4278211840,
				4278207488,
				4278198784,
				4278194432,
				4293787648,
				4292673536,
				4290445312,
				4289331200,
				4287102976,
				4285988864,
				4283760640,
				4282646528,
				4280418304,
				4279304192,
				4293848814,
				4292730333,
				4290493371,
				4289374890,
				4287137928,
				4286019447,
				4283782485,
				4282664004,
				4280427042,
				4279308561
			], a = 8, o, s = [], c = {}, l = i;
			for (; a < t.byteLength;) {
				let n = ``;
				for (let e = 0; e < 4; e++) n += String.fromCharCode(t.getUint8(a++));
				let r = t.getUint32(a, !0);
				if (a += 4, a += 4, n === `SIZE`) {
					let e = t.getUint32(a, !0);
					a += 4;
					let n = t.getUint32(a, !0);
					a += 4;
					let c = t.getUint32(a, !0);
					a += 4, o = {
						palette: i,
						size: {
							x: e,
							y: n,
							z: c
						}
					}, s.push(o), a += r - 12;
				} else if (n === `XYZI`) {
					let n = t.getUint32(a, !0);
					a += 4, o.data = new Uint8Array(e, a, n * 4), a += n * 4;
				} else if (n === `RGBA`) {
					l = [0];
					for (let e = 0; e < 256; e++) l[e + 1] = t.getUint32(a, !0), a += 4;
					o.palette = l;
				} else if (n === `nTRN`) {
					let e = t.getUint32(a, !0);
					a += 4;
					let n = h(t, a);
					a += n.size;
					let r = t.getUint32(a, !0);
					a += 4, a += 4;
					let i = t.getInt32(a, !0);
					a += 4;
					let o = t.getUint32(a, !0);
					a += 4;
					let s = [];
					for (let e = 0; e < o; e++) {
						let e = h(t, a);
						a += e.size;
						let n = {
							rotation: null,
							translation: null
						};
						if (e.value._r !== void 0 && (n.rotation = g(parseInt(e.value._r))), e.value._t !== void 0) {
							let t = e.value._t.split(` `).map(Number);
							n.translation = {
								x: t[0],
								y: t[1],
								z: t[2]
							};
						}
						s.push(n);
					}
					c[e] = {
						type: `transform`,
						id: e,
						attributes: n.value,
						childNodeId: r,
						layerId: i,
						frames: s
					};
				} else if (n === `nGRP`) {
					let e = t.getUint32(a, !0);
					a += 4;
					let n = h(t, a);
					a += n.size;
					let r = t.getUint32(a, !0);
					a += 4;
					let i = [];
					for (let e = 0; e < r; e++) i.push(t.getUint32(a, !0)), a += 4;
					c[e] = {
						type: `group`,
						id: e,
						attributes: n.value,
						childIds: i
					};
				} else if (n === `nSHP`) {
					let e = t.getUint32(a, !0);
					a += 4;
					let n = h(t, a);
					a += n.size;
					let r = t.getUint32(a, !0);
					a += 4;
					let i = [];
					for (let e = 0; e < r; e++) {
						let e = t.getUint32(a, !0);
						a += 4;
						let n = h(t, a);
						a += n.size, i.push({
							modelId: e,
							attributes: n.value
						});
					}
					c[e] = {
						type: `shape`,
						id: e,
						attributes: n.value,
						models: i
					};
				} else a += r;
			}
			for (let e = 0; e < s.length; e++) s[e].palette = l;
			let u = null;
			Object.keys(c).length > 0 && (u = v(0, c, s));
			let d = {
				chunks: s,
				scene: u
			}, f = !1;
			return new Proxy(d, { get(e, t) {
				return typeof t == `string` && /^\d+$/.test(t) ? (f ||= (console.warn(`THREE.VOXLoader: Accessing result as an array is deprecated. Use result.chunks[] instead.`), !0), e.chunks[parseInt(t)]) : t === `length` ? (f ||= (console.warn(`THREE.VOXLoader: Accessing result as an array is deprecated. Use result.chunks instead.`), !0), e.chunks.length) : t === Symbol.iterator ? (f ||= (console.warn(`THREE.VOXLoader: Iterating result as an array is deprecated. Use result.chunks instead.`), !0), e.chunks[Symbol.iterator].bind(e.chunks)) : e[t];
			} });
		}
	};
	function b(n) {
		let r = n.data, a = n.size, o = n.palette, s = a.x, c = a.y, d = a.z, f = new Uint8Array(s * c * d);
		for (let e = 0; e < r.length; e += 4) {
			let t = r[e + 0], n = r[e + 1], i = r[e + 2], a = r[e + 3];
			f[t + n * s + i * s * c] = a;
		}
		let m = [], h = [], g = [], _ = new U$3(), v = !1, y = [
			s,
			c,
			d
		];
		for (let e = 0; e < 3; e++) {
			let t = (e + 1) % 3, n = (e + 2) % 3, r = y[e], i = y[t], a = y[n], l = [
				0,
				0,
				0
			], u = new Int16Array(i * a);
			l[e] = 1;
			for (let y = 0; y <= r; y++) {
				let b = 0;
				for (let o = 0; o < a; o++) for (let a = 0; a < i; a++) {
					let i = [
						0,
						0,
						0
					];
					i[e] = y, i[t] = a, i[n] = o;
					let d = i[0], p = i[1], m = i[2], h = y > 0 ? f[d - l[0] + (p - l[1]) * s + (m - l[2]) * s * c] : 0, g = y < r ? f[d + p * s + m * s * c] : 0;
					h > 0 && g === 0 ? u[b] = h : g > 0 && h === 0 ? u[b] = -g : u[b] = 0, b++;
				}
				b = 0;
				for (let r = 0; r < a; r++) for (let l = 0; l < i;) {
					let f = u[b];
					if (f !== 0) {
						let x = 1;
						for (; l + x < i && u[b + x] === f;) x++;
						let S = 1, C = !1;
						for (; r + S < a && !C;) {
							for (let e = 0; e < x; e++) if (u[b + e + S * i] !== f) {
								C = !0;
								break;
							}
							C || S++;
						}
						let w = [
							0,
							0,
							0
						];
						w[e] = y, w[t] = l, w[n] = r;
						let T = [
							0,
							0,
							0
						], E = [
							0,
							0,
							0
						];
						T[t] = x, E[n] = S;
						let D = o[Math.abs(f)], O = ((D | 0) & 255) / 255, k = (D >> 8 & 255) / 255, A = (D >> 16 & 255) / 255;
						(O > 0 || k > 0 || A > 0) && (v = !0), _.setRGB(O, k, A, Sn);
						let j = (e) => [
							e[0] - s / 2,
							e[2] - d / 2,
							-e[1] + c / 2
						], M = j(w), N = j([
							w[0] + T[0],
							w[1] + T[1],
							w[2] + T[2]
						]), P = j([
							w[0] + T[0] + E[0],
							w[1] + T[1] + E[1],
							w[2] + T[2] + E[2]
						]), F = j([
							w[0] + E[0],
							w[1] + E[1],
							w[2] + E[2]
						]), I = m.length / 3;
						f > 0 ? (m.push(...M, ...N, ...P, ...F), h.push(I, I + 1, I + 2, I, I + 2, I + 3)) : (m.push(...M, ...F, ...P, ...N), h.push(I, I + 1, I + 2, I, I + 2, I + 3)), g.push(_.r, _.g, _.b, _.r, _.g, _.b, _.r, _.g, _.b, _.r, _.g, _.b);
						for (let e = 0; e < S; e++) for (let t = 0; t < x; t++) u[b + t + e * i] = 0;
						l += x, b += x;
					} else l++, b++;
				}
			}
		}
		let b = new J$3();
		b.setAttribute(`position`, new K$2(m, 3)), b.setIndex(h), b.computeVertexNormals();
		let x = new Ku();
		return v && (b.setAttribute(`color`, new K$2(g, 3)), x.vertexColors = !0), new ms(b, x);
	}
	// plugins/asset-browser/src/viewer/paths.ts
	/** The paths a model writes for its textures: often from somebody else's Windows machine. Pure. */
	/** As written, with `/` between folders and nothing around it. */
	function normalisePath(path) {
		return path.replace(/\0[\s\S]*$/, "").trim().replace(/^["']+|["']+$/g, "").replaceAll("\\", "/").replace(/([^:/])\/{2,}/g, "$1/").replace(/^(?:\.\/)+/, "");
	}
	var ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
	function find(bytes, what, from) {
		for (let i = bytes.indexOf(what[0], from); i >= 0; i = bytes.indexOf(what[0], i + 1)) {
			let j = 1;
			while (j < what.length && bytes[i + j] === what[j]) j++;
			if (j === what.length) return i;
		}
		return -1;
	}
	/**
	* The texture paths in an FBX by their file name. three's loader keeps the name alone, and the folder is what tells
	* `wood/diffuse.png` from `metal/diffuse.png`; a name with two folders is left out for the same reason.
	*/
	function fbxPaths(buffer) {
		const bytes = new Uint8Array(buffer);
		const key = ascii("RelativeFilename");
		const text = new TextDecoder();
		const seen = /* @__PURE__ */ new Map();
		for (let at = find(bytes, key, 0), n = 0; at >= 0 && n < 5e3; at = find(bytes, key, at + key.length), n++) {
			const p = at + key.length;
			let raw = "";
			if (bytes[p] === 83) {
				const length = bytes.length >= p + 5 ? new DataView(buffer).getUint32(p + 1, true) : 0;
				if (length < 4096) raw = text.decode(bytes.subarray(p + 5, p + 5 + length));
			} else if (bytes[p] === 58) raw = /^:\s*"([^"\r\n]*)"/.exec(text.decode(bytes.subarray(p, p + 4096)))?.[1] ?? "";
			const path = normalisePath(raw);
			const name = raw.split("\\").pop();
			if (!path || !name) continue;
			seen.set(name, seen.has(name) && seen.get(name) !== path ? null : path);
		}
		return new Map([...seen].filter((e) => e[1] !== null));
	}
	// plugins/asset-browser/src/viewer/unity/yaml.ts
	/**
	* Unity's own files as text: materials, prefabs, `.meta`. They are a small part of YAML, written by one program, so this reads that
	* part and nothing more. Numbers stay text: ids have 64 bits. Pure.
	*/
	var DEEP$1 = 60;
	var KEY = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'{[\-#][^:]*?|-[^\s:][^:]*?)):(?: +(.*)|)$/;
	var map = () => Object.create(null);
	/** What Unity writes when a project's assets are not kept as text. */
	var BINARY = "This file is saved in Unity's binary form. With Asset Serialization set to Force Text in the project's settings, Unity writes it so that it can be shown.";
	/** The objects in a file. */
	function unityDocs(bytes) {
		const all = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
		if (all.subarray(0, 64).includes(0)) throw new ViewerError(BINARY);
		const text = new TextDecoder().decode(all);
		const heads = [...text.matchAll(/^--- !u!(\d+) &(-?\d+)( stripped)?.*$/gm)];
		if (!heads.length) throw new ViewerError("This is not one of Unity's files.");
		return heads.map((head, i) => {
			let data = null;
			return {
				cls: Number(head[1]),
				id: head[2],
				stripped: !!head[3],
				get data() {
					if (data) return data;
					const whole = readYaml(text.slice(head.index + head[0].length, heads[i + 1]?.index));
					return data = asMap(Object.values(whole)[0]);
				}
			};
		});
	}
	function readYaml(text) {
		return asMap(new Reader(text.split(/\r?\n/)).block(0, 0));
	}
	var Reader = class {
		at = 0;
		lines;
		constructor(lines) {
			this.lines = lines;
		}
		/** The next line that says something; its indentation, or -1 at the end. */
		next() {
			for (; this.at < this.lines.length; this.at++) {
				const line = this.lines[this.at];
				const indent = line.search(/\S/);
				if (indent < 0 || line[indent] === "#" || !indent && /^(%|---|\.\.\.)/.test(line)) continue;
				return indent;
			}
			return -1;
		}
		block(least, deep) {
			if (deep > DEEP$1) throw damaged();
			const indent = this.next();
			if (indent < least) return "";
			const first = this.lines[this.at].slice(indent);
			if (/^-( |$)/.test(first)) return this.list(indent, deep);
			return KEY.test(first) ? this.map(indent, deep) : this.scalar(first, indent - 1);
		}
		list(indent, deep) {
			const out = [];
			while (this.next() === indent) {
				const line = this.lines[this.at];
				if (!/^-( |$)/.test(line.slice(indent))) break;
				this.lines[this.at] = `${" ".repeat(indent + 2)}${line.slice(indent + 2)}`;
				if (line.slice(indent + 2).trim()) out.push(this.block(indent + 1, deep + 1));
				else {
					this.at++;
					out.push(this.next() > indent ? this.block(indent + 1, deep + 1) : "");
				}
			}
			return out;
		}
		map(indent, deep) {
			const out = map();
			while (this.next() === indent) {
				const found = KEY.exec(this.lines[this.at].slice(indent));
				if (!found) break;
				const key = plain$1(found[1]);
				let value;
				if (found[2]?.trim()) value = this.scalar(found[2], indent);
				else {
					this.at++;
					const below = this.next();
					const list = below === indent && /^-( |$)/.test(this.lines[this.at].slice(indent));
					value = below > indent || list ? this.block(indent, deep + 1) : "";
				}
				if (key === "data" && key in out) {
					const before = out[key];
					if (Array.isArray(before)) before.push(value);
					else out[key] = [before, value];
				} else out[key] = value;
			}
			return out;
		}
		/** A value that begins on this line. It goes on below for as long as lines are further in than `indent`. */
		scalar(start, indent) {
			this.at++;
			const kind = start[0];
			const parts = [start.trim()];
			const more = () => {
				const line = this.lines[this.at];
				if (line === void 0 || line.trim() && line.search(/\S/) <= indent) return false;
				this.at++;
				parts.push(line.trim());
				return true;
			};
			if (kind === "{" || kind === "[") {
				while (!whole(parts.join(" ")) && more());
				return new Flow(parts.join(" ")).value(0);
			}
			if (kind === "\"" || kind === "'") {
				const closed = kind === "\"" ? /^"(?:[^"\\]|\\[^])*"\s*$/ : /^'(?:[^']|'')*'\s*$/;
				while (!closed.test(folded(parts)) && more());
				return plain$1(folded(parts));
			}
			while (more());
			return folded(parts).trimEnd();
		}
	};
	/** Lines of one text: a break is a space, an empty line is a break. */
	function folded(parts) {
		if (parts.length === 1) return parts[0];
		let out = parts[0];
		let empty = 0;
		for (const part of parts.slice(1)) {
			if (!part) {
				empty++;
				continue;
			}
			if (empty) out += "\n".repeat(empty) + part;
			else out = /(^|[^\\])(\\\\)*\\$/.test(out) ? out.slice(0, -1) + part.replace(/^\\(?= )/, "") : `${out} ${part}`;
			empty = 0;
		}
		return out;
	}
	function whole(text) {
		let open = 0;
		for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) open += token === "{" || token === "[" ? 1 : token === "}" || token === "]" ? -1 : 0;
		return open <= 0;
	}
	/** `{fileID: 0, guid: …, type: 3}` */
	var Flow = class {
		at = 0;
		text;
		constructor(text) {
			this.text = text;
		}
		value(deep) {
			if (deep > DEEP$1) throw damaged();
			this.skip();
			const c = this.text[this.at];
			if (c === "[") {
				const out = [];
				for (this.at++; this.more("]");) out.push(this.value(deep + 1));
				return out;
			}
			if (c === "{") {
				const out = map();
				for (this.at++; this.more("}");) {
					const key = this.token(true);
					this.skip();
					if (this.text[this.at] === ":") {
						this.at++;
						out[key] = this.value(deep + 1);
					} else out[key] = "";
				}
				return out;
			}
			return this.token(false);
		}
		skip() {
			while (/\s/.test(this.text[this.at] ?? "")) this.at++;
		}
		/** Whether there is another one before `end`, which is passed otherwise. */
		more(end) {
			this.skip();
			if (this.text[this.at] === ",") this.at++;
			this.skip();
			if (this.at < this.text.length && this.text[this.at] !== end) return true;
			this.at++;
			return false;
		}
		token(key) {
			this.skip();
			const rest = key ? /("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:,}\]]*)/y : /("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,}\]]*)/y;
			rest.lastIndex = this.at;
			const found = rest.exec(this.text)?.[0] ?? "";
			this.at += Math.max(1, found.length);
			return plain$1(found.trim());
		}
	};
	var ESCAPES = {
		n: "\n",
		t: "	",
		r: "\r",
		"0": "\0",
		a: "\x07",
		b: "\b",
		e: "\x1B",
		f: "\f",
		v: "\v",
		_: "\xA0"
	};
	function plain$1(text) {
		if (text.length > 1 && text[0] === "'" && text.at(-1) === "'") return text.slice(1, -1).replaceAll("''", "'");
		if (text.length < 2 || text[0] !== "\"" || text.at(-1) !== "\"") return text;
		return text.slice(1, -1).replace(/\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|U([0-9a-f]{8})|(.))/gi, (_, x, u, long, one) => {
			const code = x ?? u ?? long;
			if (code !== void 0) return Number.parseInt(code, 16) <= 1114111 ? String.fromCodePoint(Number.parseInt(code, 16)) : "";
			return ESCAPES[one] ?? one;
		});
	}
	var NONE = Object.freeze(map());
	var asMap = (v) => v === void 0 || typeof v === "string" || Array.isArray(v) ? NONE : v;
	var asList = (v) => Array.isArray(v) ? v : [];
	var asText = (v) => typeof v === "string" ? v : "";
	function asNumber(v, or = 0) {
		const n = typeof v === "string" && v ? Number(v) : NaN;
		return Number.isFinite(n) ? n : or;
	}
	var GUID = /^[0-9a-f]{32}$/;
	function asRef(v) {
		const { fileID, guid } = asMap(v);
		const id = asText(fileID);
		if (!/^-?\d+$/.test(id) || id === "0") return null;
		const file = asText(guid).toLowerCase();
		return {
			id,
			guid: GUID.test(file) && !/^0+$/.test(file) ? file : null
		};
	}
	var BUILT_IN$1 = {
		10202: () => new Kc(1, 1, 1),
		10206: () => new Yc(.5, .5, 2, 32),
		10207: () => new Du(.5, 32, 20),
		10208: () => new qc(.5, 1, 12, 32),
		10209: () => new Cu(10, 10, 10, 10).rotateX(-Math.PI / 2).rotateY(Math.PI),
		10210: () => new Cu(1, 1).rotateY(Math.PI)
	};
	var builtInShape = (id) => BUILT_IN$1[id]?.() ?? null;
	/** What a material is shown on. The texture goes around twice: once would be twice as wide as it is high. */
	function ball() {
		const sphere = new Du(1, 96, 64);
		const uv = sphere.getAttribute("uv");
		for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 2 - .5);
		return sphere;
	}
	/** Bytes, and how to read a number of them, by Unity's format numbers since 2019. */
	var FORMATS = [
		[4, (v, at) => v.getFloat32(at, true)],
		[2, (v, at) => half(v.getUint16(at, true))],
		[1, (v, at) => v.getUint8(at) / 255],
		[1, (v, at) => Math.max(-1, v.getInt8(at) / 127)],
		[2, (v, at) => v.getUint16(at, true) / 65535],
		[2, (v, at) => Math.max(-1, v.getInt16(at, true) / 32767)],
		[1, (v, at) => v.getUint8(at)],
		[1, (v, at) => v.getInt8(at)],
		[2, (v, at) => v.getUint16(at, true)],
		[2, (v, at) => v.getInt16(at, true)],
		[4, (v, at) => v.getUint32(at, true)],
		[4, (v, at) => v.getInt32(at, true)]
	];
	function half(bits) {
		const sign = bits & 32768 ? -1 : 1;
		const power = bits >> 10 & 31;
		const rest = (bits & 1023) / 1024;
		return sign * (power === 0 ? rest * 2 ** -14 : power === 31 ? 0 : (1 + rest) * 2 ** (power - 15));
	}
	function hexBytes(hex) {
		const out = new Uint8Array(hex.length >> 1);
		for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.substr(i * 2, 2), 16);
		return new DataView(out.buffer);
	}
	/** A mesh as Unity saves it; null for one that is empty, compressed or not made of triangles. */
	function savedShape(mesh) {
		const vertices = asMap(mesh.m_VertexData);
		const count = asNumber(vertices.m_VertexCount);
		const channels = asList(vertices.m_Channels).map(asMap);
		const bytes = hexBytes(asText(vertices._typelessdata));
		if (!(count > 0) || count > LIMITS.vertices || !channels.length) return null;
		const strides = [];
		const read = channels.map((c) => {
			const size = asNumber(c.dimension) & 15;
			const format = FORMATS[asNumber(c.format)];
			const stream = asNumber(c.stream);
			if (!size || !format || stream > 3) return null;
			strides[stream] = Math.max(strides[stream] ?? 0, asNumber(c.offset) + (size * format[0] + 3 & -4));
			return {
				size,
				format,
				stream,
				offset: asNumber(c.offset)
			};
		});
		const starts = [];
		let end = 0;
		for (let s = 0; s < strides.length; s++) {
			starts[s] = end;
			end = end + (strides[s] ?? 0) * count + 15 & -16;
		}
		const channel = (index, size) => {
			const c = read[index];
			if (!c || c.size < Math.min(size, 3)) return null;
			const stride = strides[c.stream];
			const start = starts[c.stream] + c.offset;
			if (start + stride * (count - 1) + c.size * c.format[0] > bytes.byteLength) return null;
			const out = new Float32Array(count * size).fill(size === 4 ? 1 : 0);
			for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(size, c.size); k++) out[i * size + k] = c.format[1](bytes, start + i * stride + k * c.format[0]);
			return out;
		};
		const many = channels.length > 8;
		const position = channel(0, 3);
		if (!position) return null;
		const normal = channel(1, 3);
		const color = channel(many ? 3 : 2, 4);
		const uv = channel(many ? 4 : 3, 2);
		for (const v of [position, normal]) if (v) for (let i = 0; i < v.length; i += 3) v[i] = -v[i];
		const wide = asNumber(mesh.m_IndexFormat) === 1;
		const raw = hexBytes(asText(mesh.m_IndexBuffer));
		const indices = [];
		const geometry = new J$3();
		asList(mesh.m_SubMeshes).map(asMap).forEach((part, at) => {
			const start = indices.length;
			const size = wide ? 4 : 2;
			const first = asNumber(part.firstByte);
			const n = Math.min(asNumber(part.indexCount), Math.floor((raw.byteLength - first) / size));
			if (asNumber(part.topology) === 0) for (let i = 0; i + 2 < n; i += 3) {
				const [a, b, c] = [
					0,
					2,
					1
				].map((k) => asNumber(part.baseVertex) + (wide ? raw.getUint32(first + (i + k) * size, true) : raw.getUint16(first + (i + k) * size, true)));
				if (a < count && b < count && c < count) indices.push(a, b, c);
			}
			geometry.addGroup(start, indices.length - start, at);
		});
		if (!indices.length) return null;
		geometry.setIndex(indices);
		geometry.setAttribute("position", new G$3(position, 3));
		if (normal) geometry.setAttribute("normal", new G$3(normal, 3));
		if (color) geometry.setAttribute("color", new G$3(color, 4));
		if (uv) geometry.setAttribute("uv", new G$3(uv, 2));
		return geometry;
	}
	// plugins/asset-browser/src/viewer/unity/project.ts
	/**
	* The other files of the project a Unity file is from, by the ids their `.meta` files have. Asked for through the same door as a
	* model's textures, by paths of their own that no file of a collection can have:
	*
	*   unity:meta              the `.meta` of the file that is read
	*   unity:<guid>            the file with this id, as a `File` with its name
	*   unity:<guid>/meta       and its `.meta`
	*   unity:<guid>/at/<path>  what that file means by a path
	*/
	var byGuid = (guid) => `unity:${guid}`;
	var NAMED = /^unity:([0-9a-f]{32})(?:\/(meta)|\/at\/(.+))?$/s;
	/** What one of the paths above asks for; null for any other path. */
	function unityPath(path) {
		const found = NAMED.exec(path);
		return found && {
			guid: found[1],
			meta: !!found[2],
			path: found[3] ?? null
		};
	}
	/** The ids among paths. */
	var guidsOf = (paths) => [...new Set([...paths].map((p) => unityPath(p)).filter((n) => n !== null && !n.meta && n.path === null).map((n) => n.guid))];
	/** Unity's own things (`…e…`, `…f…`) and those of its packages, which are in no project. */
	var UNITYS = /^0{15,}|^31321ba15b8f8eb4c954353edc038b1d$/;
	var isUnitys = (guid) => UNITYS.test(guid);
	var AT_ONCE = 8;
	var MOST = 5e3;
	var META_BYTES = 8e6;
	var Project = class {
		/** What was asked for and is nowhere, by its paths. */
		missing = /* @__PURE__ */ new Set();
		files = /* @__PURE__ */ new Map();
		metas = /* @__PURE__ */ new Map();
		waiting = [];
		ask;
		asking = 0;
		bytes = 0;
		constructor(ask) {
			this.ask = ask;
		}
		file(guid) {
			let found = this.files.get(guid);
			if (!found) {
				if (this.files.size >= MOST) throw tooLarge();
				this.files.set(guid, found = this.fetch(guid));
			}
			return found;
		}
		async fetch(guid) {
			if (isUnitys(guid)) return null;
			const blob = await this.get(byGuid(guid));
			if (!blob) {
				this.missing.add(byGuid(guid));
				return null;
			}
			this.bytes += blob.size;
			if (this.bytes > LIMITS.unpacked) throw tooLarge();
			return blob instanceof File ? blob : new File([blob], "");
		}
		/** How Unity was told to import a file (none: the one that is read): what is in its `.meta` below the id. */
		importer(guid) {
			const path = guid ? `${byGuid(guid)}/meta` : "unity:meta";
			let found = this.metas.get(path);
			if (!found) this.metas.set(path, found = this.settings(path));
			return found;
		}
		async settings(path) {
			const blob = await this.get(path);
			if (!blob || blob.size > META_BYTES) return asMap(void 0);
			try {
				const whole = readYaml(await blob.text());
				return asMap(Object.entries(whole).find(([key]) => /Importer$/.test(key))?.[1]);
			} catch {
				return asMap(void 0);
			}
		}
		async get(path) {
			if (this.asking >= AT_ONCE) await new Promise((go) => this.waiting.push(go));
			else this.asking++;
			try {
				return await this.ask(path);
			} finally {
				const next = this.waiting.shift();
				if (next) next();
				else this.asking--;
			}
		}
	};
	// plugins/asset-browser/src/viewer/unity/material.ts
	/**
	* A Unity material as one of three's. What a property means is known for the shaders that come with Unity (built-in, URP and HDRP); for
	* a studio's own one it is guessed by the names nearly everybody uses. Read in the worker; `shade.ts` does the rest in the window.
	*/
	/** What has no colour of its own. */
	var PLAIN = 12106946;
	var MAT_BYTES = 8e6;
	var BUILT_IN = "0000000000000000f000000000000000";
	var SHADERS = {
		"933532a4fcc9baf4fa0491de14d08ed7": ["urp"],
		"8d2bb70cbf9db8d4da26e15b26e74248": ["urp"],
		"650dd9526735d5b46b79224bc6e94025": ["urp", true],
		"6e4ae4064600d784cac1e41a9e6f2e59": ["hdrp"],
		...Object.fromEntries([
			"10750",
			"10751",
			"10752",
			"10753",
			"10755",
			"200",
			"201",
			"202",
			"203",
			"204",
			"205",
			"206",
			"207",
			"208",
			"209",
			"211"
		].map((id) => [`${BUILT_IN}${id}`, ["standard", true]]))
	};
	/** Built-in ones without settings for it: see through, or with holes. */
	var CLEAR = /^(30|31|32|33|34|35|36|10750|10753|20\d)$/;
	var HOLES = /^(5[0-6]|10751)$/;
	/** `- _Color: {…}`, as it is now, and the `data: {first: {name: _Color}, second: {…}}` of before 5.5. */
	function* properties(v) {
		for (const one of Array.isArray(v) ? v : [asMap(v).data ?? []].flat()) {
			const map = asMap(one);
			if ("second" in map) yield [asText(asMap(map.first).name) || asText(map.first), map.second];
			else yield* Object.entries(map);
		}
	}
	function saved(data) {
		const all = asMap(data.m_SavedProperties);
		const pair = (v, or) => [asNumber(asMap(v).x, or), asNumber(asMap(v).y, or)];
		const out = {
			name: asText(data.m_Name).slice(0, 200),
			shader: asRef(data.m_Shader),
			keywords: new Set([...asText(data.m_ShaderKeywords).split(/\s+/), ...asList(data.m_ValidKeywords).map(asText)].filter(Boolean)),
			queue: asNumber(data.m_CustomRenderQueue, -1),
			type: asText(asMap(data.stringTagMap).RenderType),
			dark: (asNumber(data.m_LightmapFlags) & 4) > 0,
			textures: /* @__PURE__ */ new Map(),
			numbers: /* @__PURE__ */ new Map(),
			colors: /* @__PURE__ */ new Map()
		};
		for (const [name, v] of properties(all.m_TexEnvs)) {
			const { guid } = asRef(asMap(v).m_Texture) ?? {};
			out.textures.set(name, guid ? {
				guid,
				scale: pair(asMap(v).m_Scale, 1),
				offset: pair(asMap(v).m_Offset, 0)
			} : null);
		}
		for (const list of [all.m_Ints, all.m_Floats]) for (const [name, v] of properties(list)) out.numbers.set(name, asNumber(v));
		for (const [name, v] of properties(all.m_Colors)) {
			const { r, g, b, a } = asMap(v);
			out.colors.set(name, [
				asNumber(r),
				asNumber(g),
				asNumber(b),
				asNumber(a, 1)
			]);
		}
		return out;
	}
	var NOT_BASE = /normal|bump|metal|smooth|gloss|rough|spec|mask|occl|emiss|glow|detail|height|parallax|noise|ramp|lightmap|shadow|cube|flow|foam|dissolve|matcap|_lut|^_?ao/i;
	var Materials = class {
		project;
		made = /* @__PURE__ */ new Map();
		textures = /* @__PURE__ */ new Map();
		constructor(project) {
			this.project = project;
		}
		/** The material that `file` has under this id. */
		of(guid, id, file) {
			return this.once(`${guid}/${id}`, async () => {
				const doc = file.size <= MAT_BYTES && pick(unityDocs(await file.arrayBuffer()), id);
				return doc ? this.make(await this.whole(doc)) : plain();
			});
		}
		/** One that is written in the file that is read. */
		here(doc) {
			return this.once(doc.id, async () => this.make(await this.whole(doc)));
		}
		once(key, make) {
			let found = this.made.get(key);
			if (!found) this.made.set(key, found = make());
			return found;
		}
		/** With what it has from the material it is a variant of. */
		async whole(doc, deep = 0) {
			const own = saved(doc.data);
			const parent = asRef(doc.data.m_Parent);
			const file = parent?.guid && deep < 8 ? await this.project.file(parent.guid) : null;
			const above = file && file.size <= MAT_BYTES ? pick(unityDocs(await file.arrayBuffer()), parent.id) : null;
			if (!above) return own;
			const base = await this.whole(above, deep + 1);
			return {
				...own,
				shader: own.shader ?? base.shader,
				keywords: own.keywords.size ? own.keywords : base.keywords,
				queue: own.queue < 0 ? base.queue : own.queue,
				type: own.type || base.type,
				textures: new Map([...base.textures, ...own.textures]),
				numbers: new Map([...base.numbers, ...own.numbers]),
				colors: new Map([...base.colors, ...own.colors])
			};
		}
		async make(m) {
			const { guid = null, id = "" } = m.shader ?? {};
			const builtIn = guid === BUILT_IN;
			const [family, unlit = false] = SHADERS[builtIn ? guid + id : guid ?? ""] ?? [builtIn ? "standard" : "other"];
			const other = family === "other";
			const number = (names, or) => m.numbers.get(names.find((n) => m.numbers.has(n)) ?? "") ?? or;
			const slot = (...names) => m.textures.get(names.find((n) => m.textures.get(n)) ?? "") ?? null;
			const color = (...names) => m.colors.get(names.find((n) => m.colors.has(n)) ?? "") ?? null;
			const baseName = family === "standard" ? "_MainTex" : family === "urp" ? "_BaseMap" : family === "hdrp" ? "_BaseColorMap" : baseOf(m);
			const base = slot(baseName);
			const [r, g, b, a] = (family === "standard" ? color("_Color", "_TintColor") : other && /main/i.test(baseName) ? color("_Color", "_BaseColor", ...TINTS) : color("_BaseColor", "_Color", ...TINTS)) ?? [
				1,
				1,
				1,
				1
			];
			const tint = srgb(r, g, b);
			const mode = number(["_Mode"], 0);
			const clear = builtIn && CLEAR.test(id) || (family === "standard" ? mode >= 2 : number(["_Surface", "_SurfaceType"], 0) === 1) || other && (m.type === "Transparent" || m.queue >= 2700);
			const holes = !clear && (builtIn && HOLES.test(id) || (family === "standard" ? mode === 1 : number(["_AlphaClip", "_AlphaCutoffEnable"], 0) === 1) || m.keywords.has("_ALPHATEST_ON") || other && (m.type === "TransparentCutout" || m.queue >= 2450 && m.queue < 2700));
			const adding = clear && (number(["_Blend"], 0) === 2 || builtIn && /^20[0-2]$/.test(id) || number(["_DstBlend"], 10) === 1);
			const both = number(["_Cull", "_CullMode"], 2) === 0 || number(["_DoubleSidedEnable"], 0) === 1 || builtIn && /^(10753|2\d\d)$/.test(id);
			const common = {
				name: m.name,
				color: tint,
				map: base && await this.texture(base, base, true),
				transparent: clear,
				opacity: clear ? Math.min(1, Math.max(0, a)) : 1,
				depthWrite: !clear,
				alphaTest: holes ? Math.min(.99, Math.max(.01, number([
					"_Cutoff",
					"_AlphaCutoff",
					"_AlphaClipThreshold",
					"_AlphaClip"
				], .5))) : 0,
				side: both ? 2 : number(["_Cull", "_CullMode"], 2) === 1 ? 1 : 0,
				...adding ? { blending: 2 } : {}
			};
			if (unlit) return new Xo(common);
			const made = new Ku(common);
			const channels = {};
			const place = base ?? {
				scale: [1, 1],
				offset: [0, 0]
			};
			const map = async (s, asColor = false) => s && await this.texture(s, place, asColor);
			const bumps = slot("_BumpMap", "_NormalMap") ?? (other ? slot("_Normal", "_NormalTex", "_BumpTex", "_Normals") : null);
			if (bumps) {
				const how = await this.project.importer(bumps.guid);
				const strength = number([
					"_BumpScale",
					"_NormalScale",
					"_NormalStrength"
				], 1);
				if (asNumber(asMap(how.bumpmap).convertToNormalMap) === 1) {
					made.bumpMap = await map(bumps);
					made.bumpScale = strength * asNumber(asMap(how.bumpmap).heightScale, .25) * 4;
				} else {
					made.normalMap = await map(bumps);
					made.normalScale.set(strength, asNumber(how.flipGreenChannel) === 1 ? -strength : strength);
				}
			}
			const specular = family === "hdrp" ? number(["_MaterialID"], 1) === 4 : builtIn ? id === "45" || id !== "46" && m.colors.has("_SpecColor") : family === "urp" && number(["_WorkflowMode"], 1) === 0;
			const mask = family === "hdrp" ? slot("_MaskMap") : null;
			const metals = mask ?? slot(specular ? "_SpecGlossMap" : "_MetallicGlossMap");
			const smoothness = number(family === "standard" ? ["_Glossiness", "_Shininess"] : ["_Smoothness", "_Glossiness"], other && !m.numbers.has("_Roughness") ? .3 : .5);
			made.metalness = specular ? 0 : Math.min(1, Math.max(0, number(["_Metallic", "_Metalness"], 0)));
			made.roughness = 1 - Math.min(1, Math.max(0, other && m.numbers.has("_Roughness") ? 1 - m.numbers.get("_Roughness") : smoothness));
			if (builtIn && id !== "45" && id !== "46" && !m.numbers.has("_Shininess")) made.roughness = 1;
			const between = (name, most) => [number([`${name}RemapMin`], 0), number([`${name}RemapMax`], most)];
			if (metals) {
				const texture = await map(metals);
				if (!specular) {
					made.metalnessMap = texture;
					made.metalness = 1;
					channels.metal = mask ? between("_Metallic", 1) : [0, 1];
				}
				made.roughnessMap = texture;
				channels.smooth = mask ? between("_Smoothness", 1) : [0, family === "standard" ? number(["_GlossMapScale"], 1) : smoothness];
			}
			if (made.map && !mask && (m.keywords.has("_SMOOTHNESS_TEXTURE_ALBEDO_CHANNEL_A") || number(["_SmoothnessTextureChannel"], 0) === 1)) {
				made.roughnessMap = made.map;
				channels.smooth = [0, family === "standard" ? number(["_GlossMapScale"], 1) : smoothness];
			}
			if (specular && !metals) {
				const [sr, sg, sb] = color("_SpecColor") ?? [
					.2,
					.2,
					.2
				];
				const back = srgb(sr, sg, sb);
				const metal = Math.min(1, Math.max(0, (Math.max(back.r, back.g, back.b) - .1) / .4));
				made.color.lerp(back, metal);
				made.metalness = metal;
			}
			const shade = mask ?? slot("_OcclusionMap");
			if (shade) {
				made.aoMap = await map(shade);
				made.aoMapIntensity = mask ? 1 : Math.min(1, Math.max(0, number(["_OcclusionStrength"], 1)));
				channels.shade = mask ? between("_AO", 1) : [0, 1];
			}
			const glow = slot("_EmissionMap", "_EmissiveColorMap");
			const light = family === "hdrp" ? color("_EmissiveColorLDR", "_EmissiveColor") : color("_EmissionColor");
			if (light && Math.max(light[0], light[1], light[2]) > 0 && (family === "hdrp" || m.keywords.has("_EMISSION") || other && glow && !m.dark)) {
				const [er, eg, eb] = light;
				const most = Math.max(1, er, eg, eb);
				made.emissive = srgb(er / most, eg / most, eb / most);
				made.emissiveIntensity = Math.min(4, most);
				made.emissiveMap = await map(glow, true);
			}
			made.userData = {
				...Object.keys(channels).length ? { unity: channels } : {},
				...other && !made.map ? { painted: true } : {}
			};
			return made;
		}
		/** A picture, laid out as `place` says. */
		texture(slot, place, asColor) {
			const key = [
				slot.guid,
				asColor,
				place.scale,
				place.offset
			].join(" ");
			let found = this.textures.get(key);
			if (!found) this.textures.set(key, found = this.load(slot.guid, place, asColor));
			return found;
		}
		async load(guid, place, asColor) {
			const how = await this.project.importer(guid);
			const settings = asMap(how.textureSettings);
			const texture = new z$4({ ref: byGuid(guid) });
			const wrap = (v) => [
				1e3,
				1001,
				1002,
				1002
			][asNumber(v ?? settings.wrapMode)] ?? 1e3;
			texture.wrapS = wrap(settings.wrapU);
			texture.wrapT = wrap(settings.wrapV);
			texture.repeat.set(...place.scale);
			texture.offset.set(...place.offset);
			const sharp = asNumber(settings.filterMode, 1) === 0;
			if (sharp) {
				texture.magFilter = Le$1;
				texture.minFilter = Be$1;
			}
			if (asNumber(asMap(how.mipmaps).enableMipMap, 1) === 0) {
				texture.minFilter = sharp ? Le$1 : He$1;
				texture.generateMipmaps = false;
			}
			if (asColor) texture.colorSpace = Sn;
			return texture;
		}
	};
	var TINTS = [
		"_MainColor",
		"_AlbedoColor",
		"_DiffuseColor",
		"_BaseTint",
		"_Tint",
		"_TintColor",
		"_ColorTint",
		"_MainTint"
	];
	/** The texture a shader nobody knows most likely has its colours from. */
	function baseOf(m) {
		const there = [...m.textures].filter(([, t]) => t).map(([name]) => name);
		return [
			"_BaseMap",
			"_BaseColorMap",
			"_MainTex",
			"_BaseTexture",
			"_BaseTex",
			"_Albedo",
			"_AlbedoMap",
			"_AlbedoTex",
			"_Diffuse",
			"_DiffuseMap"
		].find((n) => there.includes(n)) ?? there.find((n) => /albedo|base|diffuse|main|colou?r/i.test(n) && !NOT_BASE.test(n)) ?? there.find((n) => !NOT_BASE.test(n)) ?? "";
	}
	/** A `.mat` may begin with something a render pipeline wrote down for itself. */
	var pick = (docs, id) => docs.find((d) => d.cls === 21 && d.id === id) ?? docs.find((d) => d.cls === 21);
	function srgb(r, g, b) {
		const fine = (v) => Math.min(16, Math.max(0, v));
		return new U$3().setRGB(fine(r), fine(g), fine(b), Sn);
	}
	var plain = () => new Ku({
		color: PLAIN,
		roughness: .6
	});
	var painted = /* @__PURE__ */ new WeakMap();
	/** The same material, with the colours painted on this shape's vertices if it is one that shows them. */
	function onShape(material, geometry) {
		if (!material.userData.painted || !geometry.hasAttribute("color")) return material;
		let other = painted.get(material);
		if (!other) {
			painted.set(material, other = material.clone());
			other.vertexColors = true;
		}
		return other;
	}
	/** The first material in a file that is one. */
	function firstMaterial(bytes) {
		const doc = pick(unityDocs(bytes), "");
		if (!doc) throw new ViewerError("There is no material in this file.");
		return doc;
	}
	// plugins/asset-browser/src/viewer/unity/ids.ts
	/**
	* How prefabs name what is in a model. Unity makes an id for each object it finds in an FBX: since 2019 a hash (xxHash64) of its kind
	* and name, so nobody can say from the id what it means, only make the ids of all there is and compare. Pure.
	*/
	var ALL = (1n << 64n) - 1n;
	var A = 11400714785074694791n;
	var B = 14029467366897019727n;
	var C = 1609587929392839161n;
	var D = 9650029242287828579n;
	var E = 2870177450012600261n;
	var turn = (x, by) => (x << by | x >> 64n - by) & ALL;
	var mix = (sum, input) => turn(sum + input * B & ALL, 31n) * A & ALL;
	function xxHash64(bytes) {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
		const n = bytes.length;
		let p = 0;
		let h;
		if (n >= 32) {
			const lanes = [
				25430182151971714518n & ALL,
				B,
				0n,
				ALL - A + 1n
			];
			for (; p <= n - 32; p += 32) for (let i = 0; i < 4; i++) lanes[i] = mix(lanes[i], view.getBigUint64(p + i * 8, true));
			h = turn(lanes[0], 1n) + turn(lanes[1], 7n) + turn(lanes[2], 12n) + turn(lanes[3], 18n) & ALL;
			for (const lane of lanes) h = (h ^ mix(0n, lane)) * A + D & ALL;
		} else h = E;
		h = h + BigInt(n) & ALL;
		for (; p + 8 <= n; p += 8) h = turn(h ^ mix(0n, view.getBigUint64(p, true)), 27n) * A + D & ALL;
		if (p + 4 <= n) {
			h = turn(h ^ BigInt(view.getUint32(p, true)) * A & ALL, 23n) * B + C & ALL;
			p += 4;
		}
		for (; p < n; p++) h = turn(h ^ BigInt(bytes[p]) * E & ALL, 11n) * A & ALL;
		h = (h ^ h >> 33n) * B & ALL;
		h = (h ^ h >> 29n) * C & ALL;
		return h ^ h >> 32n;
	}
	var utf8 = new TextEncoder();
	/** The id of the `nth` object of this kind and name. */
	var hashedId = (type, name, nth = 0) => String(BigInt.asIntN(64, xxHash64(utf8.encode(`Type:${type}->${name}${nth}`))));
	/** What a model as a whole is called there. Its one node at the top, if it has only one, is this too. */
	var ROOT = "//RootNode";
	var ROOT_PATH = "//RootNode/root";
	/** The id that an object of a prefab has in another one, where it is placed as `instance`. */
	var throughInstance = (instance, id) => String((BigInt(instance) ^ BigInt(id)) & 9223372036854775807n);
	/** Unity's class numbers for what a model has objects of. */
	var CLASSES = {
		1: "GameObject",
		4: "Transform",
		23: "MeshRenderer",
		33: "MeshFilter",
		43: "Mesh",
		95: "Animator",
		137: "SkinnedMeshRenderer"
	};
	var thing = (name) => ({
		name,
		on: true,
		position: [
			0,
			0,
			0
		],
		rotation: [
			0,
			0,
			0,
			1
		],
		scale: [
			1,
			1,
			1
		],
		drawn: null,
		children: []
	});
	function* below(root) {
		const next = [root];
		const seen = /* @__PURE__ */ new Set();
		while (next.length) {
			const one = next.pop();
			if (seen.has(one)) continue;
			seen.add(one);
			yield one;
			next.push(...one.children);
		}
	}
	/** Everything that is seen; `plain` is where nobody put a material. x points the other way in three. */
	function build(root, plain) {
		const bones = /* @__PURE__ */ new Map();
		/** What a skinned mesh hangs on. */
		const hung = /* @__PURE__ */ new Map();
		const names = /* @__PURE__ */ new Map();
		const visible = (one) => one.on && one.drawn?.on && one.drawn.shape ? one.drawn : null;
		const hang = (one, above) => {
			if (!one.on) return;
			const drawn = visible(one);
			const wanted = drawn?.skinned && drawn.shape.skin?.names;
			for (let i = above.length - 1; wanted && i >= 0; i--) {
				let known = names.get(above[i]);
				if (!known) {
					names.set(above[i], known = /* @__PURE__ */ new Map());
					for (const inner of below(above[i])) if (!known.has(inner.name)) known.set(inner.name, inner);
				}
				const found = wanted.map((name) => known.get(name));
				if (!found.every((b) => b !== void 0)) continue;
				hung.set(drawn, found);
				for (const b of found) if (!bones.has(b)) bones.set(b, new Ds());
				break;
			}
			for (const child of one.children) hang(child, [...above, one]);
		};
		hang(root, []);
		const skinned = [];
		const make = (one) => {
			if (!one.on) return null;
			const drawn = visible(one);
			const children = one.children.map(make).filter((c) => c !== null);
			const bone = bones.get(one);
			if (!drawn && !bone && !children.length) return null;
			const mesh = drawn && dress(drawn);
			const node = bone ?? mesh ?? new sa();
			if (bone && mesh) bone.add(mesh);
			node.name = one.name;
			const [x, y, z] = one.position, [qx, qy, qz, qw] = one.rotation, [sx, sy, sz] = one.scale;
			node.position.set(-x, y, z);
			node.quaternion.set(qx, -qy, -qz, qw);
			if (node.quaternion.lengthSq() > 0) node.quaternion.normalize();
			else node.quaternion.identity();
			node.scale.set(sx, sy, sz);
			if (children.length) node.add(...children);
			return node;
		};
		const dress = (drawn) => {
			const shape = drawn.shape;
			const fitted = Array.from({ length: shape.slots }, (_, i) => {
				return onShape(drawn.materials[i] ?? drawn.materials.at(-1) ?? plain, shape.geometry);
			});
			const material = fitted.length === 1 ? fitted[0] : fitted;
			if (!hung.has(drawn)) return new ms(shape.geometry, material);
			const mesh = new Es(shape.geometry, material);
			skinned.push([mesh, drawn]);
			return mesh;
		};
		const made = make(root) ?? new sa();
		made.updateMatrixWorld(true);
		for (const [mesh, drawn] of skinned) mesh.bind(new js(hung.get(drawn).map((b) => bones.get(b)), drawn.shape.skin.binds), new V$5());
		return made;
	}
	// plugins/asset-browser/src/viewer/unity/model.ts
	/**
	* A model file as Unity imports it: a tree of objects with Unity's ids for them, in metres. three has read it; here it gets the shape
	* that prefabs talk about.
	*/
	var PARTS = {
		GameObject: "object",
		Transform: "transform",
		MeshRenderer: "renderer",
		SkinnedMeshRenderer: "renderer",
		MeshFilter: "filter"
	};
	var nameOf = (node) => node.userData.originalName ?? node.name;
	/** What stands for other materials than its own: `externalObjects` in its `.meta`. */
	function remapped(importer) {
		const out = /* @__PURE__ */ new Map();
		for (const one of asList(importer.externalObjects).map(asMap)) {
			const first = asMap(one.first);
			const ref = asRef(one.second);
			if (ref?.guid && /:Material$/.test(asText(first.type))) out.set(asText(first.name), ref);
		}
		return out;
	}
	/** Before 2017.3, and where it was left so, Unity took materials by their name from beside the model. */
	function materialPaths(importer, model, material) {
		const how = asMap(importer.materials);
		if (!("materials" in importer) || asText(how.materialLocation) === "1" || asNumber(how.materialImportMode, 1) === 0) return [];
		const file = (material.map?.source.data?.ref ?? "").split(/[/\\]/).pop().replace(/\.[^.]*$/, "");
		const stem = model.replace(/\.[^.]*$/, "");
		const name = {
			0: file || material.name,
			1: material.name,
			2: `${stem}-${material.name}`
		}[asNumber(how.materialName)] ?? "";
		return name && !/[/\\]/.test(name) ? [`Materials/${name}.mat`] : [];
	}
	var Model = class {
		/** Its own materials by their names, replaced where the `.meta` says so. */
		materials;
		nodes = [];
		root;
		table = /* @__PURE__ */ new Map();
		scale;
		hashed = null;
		constructor(parsed, importer, options) {
			const { root } = parsed;
			const meshes = asMap(importer.meshes);
			const unit = asNumber(meshes.useFileScale, 1) === 0 || !/\.fbx$/i.test(options.file) ? 1 : (Number(root.userData.unitScaleFactor) || 1) / 100;
			const scale = (asNumber(meshes.globalScale, 1) || 1) * unit;
			const shapes = /* @__PURE__ */ new Map();
			const read = (from, turned) => {
				if (this.nodes.length >= 5e4) throw tooLarge();
				const mesh = from;
				const drawn = mesh.isMesh && mesh.geometry.getAttribute("position")?.count ? mesh : null;
				let known = drawn && shapes.get(drawn.geometry);
				if (drawn && !known) shapes.set(drawn.geometry, known = shapeOf(drawn, scale));
				const own = materialsOf(from);
				const node = {
					name: nameOf(from),
					path: "",
					matrix: turned ? turned.clone().multiply(from.matrix) : from.matrix.clone(),
					shape: known?.shape ?? null,
					materials: known ? known.order.map((i) => own[i] ?? own[0]) : [],
					skinned: !!from.isSkinnedMesh,
					children: []
				};
				this.nodes.push(node);
				const next = [...from.children];
				while (next.length) {
					const child = next.shift();
					if (child.ID !== void 0 && child.ID === from.ID) next.unshift(...child.children);
					else node.children.push(read(child, null));
				}
				return node;
			};
			const whole = root.userData.originalName === void 0 && !root.isMesh;
			const turned = Math.abs(root.rotation.x + Math.PI / 2) < 1e-6 && new ci().setFromRotationMatrix(root.matrix).angleTo(root.quaternion) > .001 ? new V$5().makeRotationX(-Math.PI / 2) : null;
			const tops = (whole ? [...root.children] : [root]).map((top) => read(top, turned));
			const alone = tops.length === 1 && asNumber(meshes.preserveHierarchy) !== 1 && !/\.obj$/i.test(options.file);
			this.root = alone ? tops[0] : {
				name: options.file.replace(/\.[^.]*$/, ""),
				path: "",
				matrix: new V$5(),
				shape: null,
				materials: [],
				skinned: false,
				children: tops
			};
			if (!alone) this.nodes.unshift(this.root);
			const place = (node, path) => {
				node.path = path;
				const taken = /* @__PURE__ */ new Map();
				for (const child of node.children) {
					const n = taken.get(child.name) ?? 0;
					taken.set(child.name, n + 1);
					if (n) child.name = `${child.name} ${n}`;
					place(child, `${path}/${child.name}`);
				}
			};
			place(this.root, ROOT_PATH);
			this.scale = scale;
			this.materials = [...new Set(this.nodes.flatMap((n) => n.materials))];
			for (const [id, name] of Object.entries(asMap(importer.fileIDToRecycleName))) this.table.set(id, asText(name));
			for (const one of asList(importer.internalIDToNameTable).map(asMap)) this.table.set(asText(Object.values(asMap(one.first))[0]), asText(one.second));
		}
		/** A new one of it, to be placed, and what the ids in it stand for. */
		instance() {
			const things = /* @__PURE__ */ new Map();
			const make = (node) => {
				const out = thing(node.name);
				const position = new R$3(), rotation = new ci(), scale = new R$3();
				node.matrix.decompose(position, rotation, scale);
				out.position = [
					-position.x * this.scale,
					position.y * this.scale,
					position.z * this.scale
				];
				out.rotation = [
					rotation.x,
					-rotation.y,
					-rotation.z,
					rotation.w
				];
				out.scale = scale.toArray();
				if (node.shape) out.drawn = {
					shape: node.shape,
					materials: [...node.materials],
					on: true,
					skinned: node.skinned
				};
				out.children = node.children.map(make);
				const near = new Set(node.children.map((c) => /^(.*)_LOD0$/i.exec(c.name)?.[1]).filter((n) => n !== void 0));
				node.children.forEach((c, i) => {
					const far = /^(.*)_LOD[1-9]\d*$/i.exec(c.name);
					if (far && near.has(far[1])) out.children[i].on = false;
				});
				things.set(node, out);
				return out;
			};
			const root = make(this.root);
			const found = ([part, at]) => part === "mesh" || part === "material" ? null : {
				thing: things.get(this.nodes[at]),
				part
			};
			return {
				root,
				find: (id) => {
					const known = this.known(id);
					return known && found(known);
				},
				ids: () => {
					const out = [];
					for (const id of [...this.hashes().keys(), ...this.table.keys()]) {
						const known = found(this.known(id) ?? ["mesh", 0]);
						if (known) out.push([id, known]);
					}
					return out;
				}
			};
		}
		shape(id) {
			const [part, at] = this.known(id) ?? [];
			const drawn = this.nodes.filter((n) => n.shape);
			const node = part === "mesh" ? this.nodes[at] : drawn.length === 1 ? drawn[0] : null;
			return node?.shape ? {
				shape: node.shape,
				skinned: node.skinned
			} : null;
		}
		material(id) {
			const [part, at] = this.known(id) ?? [];
			return part === "material" ? this.materials[at] : this.materials.length === 1 ? this.materials[0] : null;
		}
		hashes() {
			if (this.hashed) return this.hashed;
			const all = this.hashed = /* @__PURE__ */ new Map();
			const add = (id, part, at) => {
				if (!all.has(id)) all.set(id, [part, at]);
			};
			const names = /* @__PURE__ */ new Map();
			const nth = (kind, name) => {
				const n = names.get(`${kind} ${name}`) ?? 0;
				names.set(`${kind} ${name}`, n + 1);
				return n;
			};
			this.nodes.forEach((node, at) => {
				const old = node === this.root ? ROOT : node.name;
				const n = nth("GameObject", old);
				for (const [type, part] of Object.entries(PARTS)) {
					if (part !== "object" && part !== "transform" && !node.shape) continue;
					add(hashedId(type, part === "object" ? node.path : `${node.path}/${type}`), part, at);
					add(hashedId(type, old, n), part, at);
				}
				if (node.shape) add(hashedId("Mesh", node.name, nth("Mesh", node.name)), "mesh", at);
			});
			this.materials.forEach((m, at) => add(hashedId("Material", m.name, nth("Material", m.name)), "material", at));
			return all;
		}
		known(id) {
			const found = this.hashes().get(id);
			if (found) return found;
			const name = this.table.get(id);
			const cls = Math.floor(Number(id) / 1e5);
			if (name === void 0) return null;
			if (cls === 21) {
				const at = this.materials.findIndex((m) => m.name === name);
				return at < 0 ? null : ["material", at];
			}
			const at = name === "//RootNode" ? this.nodes.indexOf(this.root) : this.nodes.findIndex((n) => n.name === name);
			const part = cls === 43 ? "mesh" : PARTS[CLASSES[cls] ?? ""];
			return at < 0 || !part ? null : [part, at];
		}
	};
	/** In metres, with one part for each material it uses: the first face's is the first. */
	function shapeOf(mesh, scale) {
		const { geometry } = mesh;
		if (scale !== 1) geometry.scale(scale, scale, scale);
		geometry.morphAttributes = {};
		const { groups } = geometry;
		const order = [...new Set(groups.map((g) => g.materialIndex ?? 0))];
		if (order.length < 2) geometry.clearGroups();
		else {
			const count = geometry.index?.count ?? geometry.getAttribute("position").count;
			if (groups.length > order.length) {
				const sorted = new Uint32Array(count);
				const parts = [];
				let end = 0;
				for (const at of order) {
					const start = end;
					for (const g of groups) if ((g.materialIndex ?? 0) === at) for (let i = g.start; i < Math.min(count, g.start + g.count); i++) sorted[end++] = geometry.index ? geometry.index.getX(i) : i;
					parts.push([start, end - start]);
				}
				geometry.setIndex(new G$3(sorted, 1));
				geometry.clearGroups();
				parts.forEach(([start, n], i) => geometry.addGroup(start, n, i));
			} else for (const g of groups) g.materialIndex = order.indexOf(g.materialIndex ?? 0);
		}
		const { skeleton, bindMatrix } = mesh;
		const by = new V$5().makeScale(scale, scale, scale);
		const back = by.clone().invert();
		const skin = skeleton?.bones.every((b) => b) && skeleton.bones.length ? {
			names: skeleton.bones.map(nameOf),
			binds: skeleton.boneInverses.map((m) => by.clone().multiply(m).multiply(bindMatrix).multiply(back))
		} : null;
		return {
			shape: {
				geometry,
				slots: Math.max(1, order.length),
				skin
			},
			order: order.length ? order : [0]
		};
	}
	// plugins/asset-browser/src/viewer/unity/prefab.ts
	var OBJECT = 1;
	var TRANSFORM = 4;
	var RENDERER = 23;
	var FILTER = 33;
	var MESH = 43;
	var SKINNED = 137;
	var LODS = 205;
	var INSTANCE = 1001;
	var RECT = 224;
	/** Prefabs in prefabs. */
	var DEEP = 20;
	/** Formats Unity reads itself and this does too. */
	var MODEL = /^(fbx|obj|dae|3ds)$/;
	var Prefabs = class {
		project;
		materials;
		read;
		models = /* @__PURE__ */ new Map();
		texts = /* @__PURE__ */ new Map();
		shapes = /* @__PURE__ */ new Map();
		wishes = /* @__PURE__ */ new Map();
		count = 0;
		/** On what has no material, or one that is not here. */
		none = plain();
		/** Pictures inside the models, by the names their textures have for them here. */
		blobs = /* @__PURE__ */ new Map();
		constructor(project, materials, read) {
			this.project = project;
			this.materials = materials;
			this.read = read;
		}
		async open(bytes) {
			const { root } = await this.place(hereOf(unityDocs(bytes), null), []);
			await Promise.all([...this.wishes.values()].map((w) => this.fulfil(w)));
			root.position = [
				0,
				0,
				0
			];
			root.on = true;
			const out = build(root, this.none);
			let any = false;
			out.traverse((node) => {
				any ||= !!node.isMesh;
			});
			if (!any) throw new ViewerError(this.project.missing.size ? "The models this prefab is made of are not in this collection." : [...below(root)].some((t) => t.drawn) ? "Nothing in this prefab can be shown: its models are in a format that is not read here." : "There is nothing to see in this prefab: it has no meshes.", guidsOf(this.project.missing));
			return out;
		}
		async place(here, chain) {
			if (chain.length > DEEP) throw tooLarge();
			const things = /* @__PURE__ */ new Map();
			const docs = [...here.docs.values()];
			const of = (cls) => docs.filter((d) => d.cls === cls && !d.stripped);
			for (const d of of(OBJECT)) {
				this.counted();
				const made = thing(asText(d.data.m_Name));
				made.on = asText(d.data.m_IsActive) !== "0";
				things.set(d.id, {
					thing: made,
					part: "object"
				});
			}
			const instances = /* @__PURE__ */ new Map();
			await Promise.all(docs.filter((d) => d.cls === INSTANCE).map(async (d) => {
				const source = asRef(d.data.m_SourcePrefab)?.guid;
				const placed = source && !chain.includes(source) ? await this.instance(source, chain) : null;
				if (placed) instances.set(d.id, placed);
			}));
			let index = null;
			/** What is in the prefabs placed here, by the ids it has here. Made when something is not found without. */
			const inside = () => {
				if (!index) {
					index = /* @__PURE__ */ new Map();
					for (const [id, placed] of instances) for (const [inner, found] of placed.ids()) index.set(throughInstance(id, inner), found);
				}
				return index;
			};
			const find = (id) => {
				const own = things.get(id);
				if (own) return own;
				const doc = here.docs.get(id);
				if (doc?.stripped) {
					const placed = instances.get(asRef(doc.data.m_PrefabInstance ?? doc.data.m_PrefabInternal)?.id ?? "");
					const source = asRef(doc.data.m_CorrespondingSourceObject ?? doc.data.m_PrefabParentObject);
					const found = placed && source && placed.find(source.id);
					if (found) return found;
				}
				return inside().get(id) ?? null;
			};
			const thingOf = (v) => {
				const ref = asRef(v);
				return ref && find(ref.id)?.thing || null;
			};
			const above = /* @__PURE__ */ new Map();
			for (const d of docs) {
				if (d.stripped || d.cls !== TRANSFORM && d.cls !== RECT) continue;
				const own = thingOf(d.data.m_GameObject);
				if (!own) continue;
				own.position = numbers(d.data.m_LocalPosition, "xyz", own.position);
				own.rotation = numbers(d.data.m_LocalRotation, "xyzw", own.rotation);
				own.scale = numbers(d.data.m_LocalScale, "xyz", own.scale);
				things.set(d.id, {
					thing: own,
					part: "transform"
				});
			}
			for (const d of docs) {
				if (d.stripped || d.cls !== TRANSFORM && d.cls !== RECT) continue;
				const own = things.get(d.id)?.thing;
				if (own) above.set(own, thingOf(d.data.m_Father));
			}
			for (const d of docs) if (d.cls === INSTANCE) {
				const placed = instances.get(d.id);
				if (!placed) continue;
				const changes = asMap(d.data.m_Modification);
				this.change(placed, changes, here);
				for (const part of [changes, d.data]) {
					for (const ref of asList(part.m_RemovedGameObjects)) {
						const gone = placed.find(asRef(ref)?.id ?? "");
						if (gone) gone.thing.on = false;
					}
					for (const ref of asList(part.m_RemovedComponents)) {
						const gone = placed.find(asRef(ref)?.id ?? "");
						if (gone?.part === "renderer" || gone?.part === "filter") gone.thing.drawn = null;
					}
				}
				above.set(placed.root, thingOf(changes.m_TransformParent));
			}
			const drawn = (t) => t.drawn ??= {
				shape: null,
				materials: [],
				on: false,
				skinned: false
			};
			const wish = (d) => {
				let w = this.wishes.get(d);
				if (!w) this.wishes.set(d, w = {
					drawn: d,
					mesh: null,
					materials: null
				});
				return w;
			};
			for (const d of docs) {
				if (d.stripped || d.cls !== RENDERER && d.cls !== FILTER && d.cls !== SKINNED) continue;
				const own = thingOf(d.data.m_GameObject);
				if (!own) continue;
				things.set(d.id, {
					thing: own,
					part: d.cls === FILTER ? "filter" : "renderer"
				});
				const it = drawn(own);
				if (d.cls !== RENDERER) wish(it).mesh = meshOf(asRef(d.data.m_Mesh), here);
				if (d.cls === FILTER) continue;
				it.skinned = d.cls === SKINNED;
				it.on = asText(d.data.m_Enabled) !== "0" && asText(d.data.m_CastShadows) !== "3";
				wish(it).materials = asList(d.data.m_Materials).map((m) => ({
					ref: asRef(m),
					here
				}));
			}
			for (const d of of(LODS)) {
				const levels = asList(d.data.m_LODs).map((l) => asList(asMap(l).renderers).map((r) => thingOf(asMap(r).renderer)).filter((t) => t !== null));
				const near = new Set(levels.find((l) => l.length));
				for (const t of levels.flat()) if (!near.has(t) && t.drawn) t.drawn.on = false;
			}
			const tops = [];
			for (const [one, up] of above) {
				let at = up;
				for (let n = 0; at && at !== one && n < above.size; n++) at = above.get(at);
				if (up && at !== one) up.children.push(one);
				else tops.push(one);
			}
			let [root] = tops;
			if (tops.length !== 1) {
				root = thing("");
				root.children = tops;
			}
			return {
				root,
				find,
				ids: () => [...inside(), ...things]
			};
		}
		counted() {
			if (++this.count > 5e4) throw tooLarge();
		}
		async instance(guid, chain) {
			const text = await this.text(guid);
			if (text) return text.docs.size ? this.place(text, [...chain, guid]) : null;
			const placed = (await this.model(guid))?.instance();
			if (placed) for (const _ of below(placed.root)) this.counted();
			return placed ?? null;
		}
		/** What was changed on a prefab where it is placed. */
		change(placed, changes, here) {
			for (const one of asList(changes.m_Modifications).map(asMap)) {
				const path = asText(one.propertyPath);
				const found = placed.find(asRef(one.target)?.id ?? "");
				if (!found) continue;
				const { thing: t, part } = found;
				const value = one.value;
				const place = /^m_Local(Position|Rotation|Scale)\.([xyzw])$/.exec(path);
				if (place && part === "transform") {
					const list = place[1] === "Position" ? t.position : place[1] === "Rotation" ? t.rotation : t.scale;
					const at = "xyzw".indexOf(place[2]);
					if (at < list.length) list[at] = asNumber(value, list[at]);
				} else if (path === "m_IsActive" && part === "object") t.on = asText(value) !== "0";
				else if (path === "m_Name" && part === "object") t.name = asText(value) || t.name;
				else if (!t.drawn || part !== "renderer" && part !== "filter") continue;
				else if (path === "m_Enabled") t.drawn.on = asText(value) !== "0";
				else if (path === "m_CastShadows") t.drawn.on &&= asText(value) !== "3";
				else {
					const w = this.wishes.get(t.drawn) ?? {
						drawn: t.drawn,
						mesh: null,
						materials: null
					};
					const at = /^m_Materials\.Array\.(?:data\[(\d{1,3})\]|(size))$/.exec(path);
					if (path === "m_Mesh") w.mesh = meshOf(asRef(one.objectReference), here);
					else if (at) {
						w.materials ??= [];
						if (at[2]) w.materials.length = t.drawn.materials.length = Math.min(256, Math.max(0, asNumber(value)));
						else w.materials[Number(at[1])] = {
							ref: asRef(one.objectReference),
							here
						};
					} else continue;
					this.wishes.set(t.drawn, w);
				}
			}
		}
		async fulfil({ drawn, mesh, materials }) {
			if (!drawn.on) return;
			const [shape, made] = await Promise.all([mesh && this.shape(mesh.ref, mesh.here), Promise.all(Array.from(materials ?? [], (m) => m && this.material(m.ref, m.here)))]);
			if (mesh) drawn.shape = shape?.shape ?? null;
			made.forEach((m, i) => {
				if (m) drawn.materials[i] = m;
			});
		}
		shape(ref, here) {
			const key = `${ref.guid ?? here.guid}/${ref.id}`;
			let found = this.shapes.get(key);
			if (!found) this.shapes.set(key, found = this.findShape(ref, here));
			return found;
		}
		async findShape(ref, here) {
			const whole = (geometry) => geometry && {
				shape: {
					geometry,
					slots: Math.max(1, geometry.groups.length),
					skin: null
				},
				skinned: false
			};
			if (ref.guid === "0000000000000000e000000000000000") {
				const geometry = builtInShape(ref.id);
				geometry?.clearGroups();
				return whole(geometry);
			}
			const text = ref.guid ? await this.text(ref.guid) : here;
			if (!text) return (await this.model(ref.guid))?.shape(ref.id) ?? null;
			const doc = text.docs.get(ref.id);
			return whole(doc?.cls === MESH ? savedShape(doc.data) : null);
		}
		async material(ref, here) {
			if (!ref) return this.none;
			if (!ref.guid) {
				const doc = here.docs.get(ref.id);
				return doc?.cls === 21 ? this.materials.here(doc) : this.none;
			}
			const file = await this.project.file(ref.guid);
			if (!file) return this.none;
			if (MODEL.test(extOf(file.name))) return (await this.model(ref.guid))?.material(ref.id) ?? this.none;
			return this.materials.of(ref.guid, ref.id, file).catch(() => this.none);
		}
		/** One of Unity's own; null when it is something else. */
		text(guid) {
			let found = this.texts.get(guid);
			if (!found) this.texts.set(guid, found = (async () => {
				const file = await this.project.file(guid);
				if (!file) return hereOf([], guid);
				if (!/^(prefab|asset|mat|mesh)$/.test(extOf(file.name))) return null;
				if (file.size > LIMITS.unityBytes) throw tooLarge();
				try {
					return hereOf(unityDocs(await file.arrayBuffer()), guid);
				} catch {
					return hereOf([], guid);
				}
			})());
			return found;
		}
		model(guid) {
			let found = this.models.get(guid);
			if (!found) this.models.set(guid, found = this.openModel(guid));
			return found;
		}
		async openModel(guid) {
			const file = await this.project.file(guid);
			const ext = extOf(file?.name ?? "");
			if (!file || !isModel(ext) || !MODEL.test(ext)) return null;
			const ask = (path) => this.project.get(`${byGuid(guid)}/at/${path}`);
			const [importer, parsed] = await Promise.all([this.project.importer(guid), this.read(file.name, file, ask).catch(() => null)]);
			if (!parsed) return null;
			const named = /* @__PURE__ */ new Set();
			parsed.root.traverse((node) => {
				for (const material of materialsOf(node)) {
					for (const [, texture] of texturesOf(material)) {
						const image = texture.source.data;
						if (!isRef(image) || named.has(image) || image.ref.startsWith("unity:")) continue;
						named.add(image);
						const inside = parsed.blobs.get(image.ref);
						if (inside) this.blobs.set(image.ref = `blob:in-model/${this.blobs.size}`, inside);
						else image.ref = `${byGuid(guid)}/at/${parsed.paths.get(image.ref) ?? image.ref}`;
					}
					material.vertexColors = false;
				}
			});
			await dress(parsed.root, importer, file.name, this.project, this.materials, ask);
			return new Model(parsed, importer, { file: file.name });
		}
	};
	/** Gives a model the materials that its `.meta` says to use. */
	async function dress(root, importer, name, project, materials, ask) {
		const others = remapped(importer);
		const all = /* @__PURE__ */ new Set();
		root.traverse((node) => {
			for (const m of materialsOf(node)) all.add(m);
		});
		const made = /* @__PURE__ */ new Map();
		await Promise.all([...all].slice(0, 500).map(async (old) => {
			const ref = others.get(old.name);
			try {
				const file = ref && await project.file(ref.guid);
				let better = file ? await materials.of(ref.guid, ref.id, file) : null;
				if (!better && !ref) for (const path of materialPaths(importer, name, old)) {
					const found = await ask(path);
					if (found) better = await materials.of(path, "", found);
				}
				if (better) made.set(old, better);
			} catch {}
		}));
		if (!made.size) return;
		root.traverse((node) => {
			const mesh = node;
			if (!mesh.material) return;
			const other = (m) => made.has(m) ? onShape(made.get(m), mesh.geometry) : m;
			mesh.material = Array.isArray(mesh.material) ? mesh.material.map(other) : other(mesh.material);
		});
	}
	var hereOf = (docs, guid) => ({
		docs: new Map(docs.map((d) => [d.id, d])),
		guid
	});
	var meshOf = (ref, here) => ref && {
		ref,
		here
	};
	var numbers = (v, keys, or) => [...keys].map((k, i) => asNumber(asMap(v)[k], or[i]));
	// plugins/asset-browser/src/viewer/xml.ts
	/**
	* XML for the worker, which has no DOMParser: as much of a document as three's Collada and 3MF loaders use. Entities a
	* file defines itself stay as they are written, so a small file cannot grow into an endless one.
	*/
	var ENTITIES = {
		amp: "&",
		lt: "<",
		gt: ">",
		quot: "\"",
		apos: "'"
	};
	var decode$1 = (text) => text.includes("&") ? text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
		if (name) return ENTITIES[name] ?? all;
		const code = dec ? Number(dec) : Number.parseInt(hex, 16);
		return code <= 1114111 ? String.fromCodePoint(code) : all;
	}) : text;
	var local = (name) => name.slice(name.indexOf(":") + 1);
	var XmlText = class {
		nodeType = 3;
		nodeName = "#text";
		textContent;
		constructor(text) {
			this.textContent = text;
		}
	};
	var XmlElement = class {
		nodeType = 1;
		nodeName;
		parentElement;
		childNodes = [];
		written;
		read = null;
		constructor(name, written, parent) {
			this.nodeName = name;
			this.written = written;
			this.parentElement = parent;
		}
		/** Read when somebody asks: a model has millions of elements, and most are asked once. */
		get attributes() {
			return this.read ??= Array.from(this.written.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), (m) => ({
				name: m[1],
				value: decode$1(m[2] ?? m[3])
			}));
		}
		get children() {
			return this.childNodes.filter((n) => n.nodeType === 1);
		}
		get textContent() {
			const { childNodes } = this;
			if (childNodes.length === 1 && childNodes[0].nodeType === 3) return childNodes[0].textContent;
			const parts = [];
			for (const node of walk(this)) if (node.nodeType === 3) parts.push(node.textContent);
			return parts.join("");
		}
		getAttribute(name) {
			return this.attributes.find((a) => a.name === name)?.value ?? null;
		}
		hasAttribute(name) {
			return this.getAttribute(name) !== null;
		}
		/** Whatever the namespace: these files use one name for one thing. */
		getAttributeNS(_, name) {
			return this.attributes.find((a) => local(a.name) === name)?.value ?? null;
		}
		getElementsByTagName(name) {
			return this.all((e) => name === "*" || e.nodeName === name);
		}
		getElementsByTagNameNS(_, name) {
			return this.all((e) => name === "*" || local(e.nodeName) === name);
		}
		/** `name`, `outer inner` and `[attribute="value"]`: nothing else is asked for. */
		querySelectorAll(selector) {
			const attribute = /^\[([\w:]+)="(.*)"\]$/.exec(selector);
			if (attribute) return this.all((e) => e.getAttribute(attribute[1]) === attribute[2]);
			const names = selector.trim().split(/\s+/);
			const last = names.pop();
			return this.all((e) => {
				if (local(e.nodeName) !== last) return false;
				let wanted = names.length - 1;
				for (let up = e.parentElement; up && wanted >= 0; up = up.parentElement) if (local(up.nodeName) === names[wanted]) wanted--;
				return wanted < 0;
			});
		}
		querySelector(selector) {
			return this.querySelectorAll(selector)[0] ?? null;
		}
		all(test) {
			const out = [];
			for (const node of walk(this)) if (node.nodeType === 1 && test(node)) out.push(node);
			return out;
		}
	};
	/** Everything under `root`, in the order it is written. */
	function* walk(root) {
		const stack = [[root.childNodes, 0]];
		while (stack.length) {
			const top = stack.at(-1);
			const node = top[0][top[1]++];
			if (!node) {
				stack.pop();
				continue;
			}
			yield node;
			if (node.nodeType === 1) stack.push([node.childNodes, 0]);
		}
	}
	var XmlDocument = class extends XmlElement {
		nodeType = 9;
		get documentElement() {
			return this.children[0];
		}
	};
	function parseXml(text) {
		const broken = () => /* @__PURE__ */ new Error("Not well-formed XML");
		const document = new XmlDocument("#document", "", null);
		let open = document;
		const after = (what, from) => {
			const at = text.indexOf(what, from);
			if (at < 0) throw broken();
			return at + what.length;
		};
		for (let at = 0; at < text.length;) {
			const tag = text.indexOf("<", at);
			if (tag !== at && open !== document) {
				const words = text.slice(at, tag < 0 ? void 0 : tag);
				if (/\S/.test(words)) open.childNodes.push(new XmlText(decode$1(words)));
			}
			if (tag < 0) break;
			if (text.startsWith("<!--", tag)) at = after("-->", tag + 4);
			else if (text.startsWith("<![CDATA[", tag)) {
				at = after("]]>", tag);
				open.childNodes.push(new XmlText(text.slice(tag + 9, at - 3)));
			} else if (text[tag + 1] === "?") at = after("?>", tag);
			else if (text[tag + 1] === "!") {
				const bracket = text.indexOf("[", tag), end = after(">", tag);
				at = bracket >= 0 && bracket < end ? after(">", after("]", bracket)) : end;
			} else if (text[tag + 1] === "/") {
				at = after(">", tag);
				if (text.slice(tag + 2, at - 1).trim() !== open.nodeName || !open.parentElement) throw broken();
				open = open.parentElement;
			} else {
				at = after(">", tag);
				while ((text.slice(tag, at).match(/"/g)?.length ?? 0) % 2) at = after(">", at);
				const empty = text[at - 2] === "/";
				const inside = text.slice(tag + 1, at - (empty ? 2 : 1));
				const name = /^[^\s]+/.exec(inside)?.[0];
				if (!name) throw broken();
				const element = new XmlElement(name, inside.slice(name.length), open);
				open.childNodes.push(element);
				if (!empty) open = element;
			}
		}
		if (open !== document || !document.documentElement) throw broken();
		return document;
	}
	/** Where there is no DOMParser, this one takes its place. */
	function provideDomParser() {
		const scope = globalThis;
		scope.DOMParser ??= class {
			parseFromString(text) {
				return parseXml(text);
			}
		};
	}
	// plugins/asset-browser/src/viewer/parse.ts
	/** Reads a model file into three's objects: in the worker, or in the window when there is none. glTF is `load.ts`'s. */
	/** No loader gets to fetch anything. */
	function closedManager() {
		return new Nd().setURLModifier((url) => url.startsWith("blob:") ? url : "blob:blocked");
	}
	var decode = (buffer) => {
		const text = new TextDecoder().decode(buffer);
		return text.includes("�") ? new TextDecoder("windows-1252").decode(buffer) : text;
	};
	async function parseModel(format, name, buffer, ask) {
		const manager = closedManager();
		const out = {
			root: new sa(),
			clips: [],
			blobs: /* @__PURE__ */ new Map(),
			paths: /* @__PURE__ */ new Map(),
			missing: []
		};
		const project = new Project(ask);
		const materials = new Materials(project);
		const inFile = (parse) => collectBlobs(out.blobs, parse);
		const mesh = (geometry, material) => {
			out.root.add(new ms(geometry, material));
		};
		switch (format) {
			case "fbx":
				out.paths = fbxPaths(buffer);
				out.root = inFile(() => new V$2(manager).parse(buffer, ""));
				break;
			case "obj": {
				const text = decode(buffer);
				const loader = new D$2(manager);
				const names = new Set([...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].slice(0, 32).map((m) => m[1]));
				let materials = "";
				for (const path of names) {
					const blob = await ask(path);
					if (blob && blob.size < 5e7) materials += `${decode(await blob.arrayBuffer())}\n`;
					else out.missing.push(path);
				}
				if (materials) {
					const made = new f(manager).parse(materials, "");
					made.preload();
					loader.setMaterials(made);
				}
				out.root = loader.parse(text);
				if (!materials) out.root.traverse((node) => node.material?.color?.set(PLAIN));
				break;
			}
			case "stl": {
				const geometry = new c$1(manager).parse(buffer);
				mesh(geometry, new Ku({
					color: PLAIN,
					roughness: .6,
					vertexColors: !!geometry.hasColors
				}));
				if (geometry.hasColors) out.root.children[0].material.color.set(16777215);
				break;
			}
			case "ply": {
				const geometry = new m$2(manager).parse(buffer);
				const vertexColors = geometry.hasAttribute("color");
				const color = vertexColors ? 16777215 : PLAIN;
				if (geometry.index?.count) mesh(geometry, new Ku({
					color,
					vertexColors,
					roughness: .7
				}));
				else {
					geometry.setIndex(null);
					out.root.add(new Mc(geometry, new Dc({
						color,
						vertexColors
					})));
				}
				break;
			}
			case "3ds":
				out.root = new m$1(manager).parse(buffer, "");
				break;
			case "dae": {
				provideDomParser();
				const read = new c$3(manager).parse(decode(buffer), "");
				if (!read?.scene) throw damaged();
				out.root = read.scene;
				break;
			}
			case "3mf":
				if (zipTotal(buffer) > LIMITS.unpacked) throw tooLarge();
				provideDomParser();
				out.root = inFile(() => new D$3(manager).parse(buffer));
				break;
			case "usdz":
				if (zipTotal(buffer) > LIMITS.unpacked) throw tooLarge();
				out.root = inFile(() => new s(manager).parse(buffer));
				break;
			case "vox": {
				const read = new y(manager).parse(buffer);
				if (!read) throw damaged();
				if (read.scene) out.root = read.scene;
				else for (const chunk of read.chunks) out.root.add(b(chunk));
				break;
			}
			case "mat":
				mesh(ball(), await materials.here(firstMaterial(buffer)));
				break;
			case "prefab": {
				const prefabs = new Prefabs(project, materials, async (file, blob, near) => parseModel(extOf(file), file, await blob.arrayBuffer(), near));
				out.root = await prefabs.open(buffer);
				out.blobs = prefabs.blobs;
				break;
			}
			default: throw new Error(`${format} is not read here`);
		}
		if (!out.root) throw damaged();
		out.clips = out.root.animations ?? [];
		if (format === "fbx" || format === "obj" || format === "dae" || format === "3ds") await dress(out.root, await project.importer(), name, project, materials, ask);
		out.missing.push(...project.missing);
		out.root.name ||= name;
		prepare(out.root);
		return out;
	}
	/**
	* What every model gets before it is shown, in the worker because it goes over every vertex: normals where the file
	* has none, bounds, and a look at how much there is.
	*/
	function prepare(root) {
		const lights = [];
		const done = /* @__PURE__ */ new Set();
		let vertices = 0;
		root.traverse((node) => {
			if (node.isLight) lights.push(node);
			const geometry = node.geometry;
			if (!geometry || done.has(geometry)) return;
			done.add(geometry);
			const position = geometry.getAttribute("position");
			if (!position) {
				geometry.setAttribute("position", new G$3(/* @__PURE__ */ new Float32Array(0), 3));
				return;
			}
			vertices += position.count;
			if (vertices > LIMITS.vertices) throw tooLarge();
			if (node.isMesh && !geometry.getAttribute("normal")) geometry.computeVertexNormals();
			if (!geometry.boundingBox) {
				if (!position.normalized && !position.isInterleavedBufferAttribute) heal(position.array);
				geometry.computeBoundingBox();
			}
			if (!geometry.boundingSphere) geometry.computeBoundingSphere();
		});
		for (const light of lights) if (light.children.length) light.intensity = 0;
		else light.removeFromParent();
	}
	/** One vertex that is not a number would leave the whole model without a size. */
	function heal(array) {
		if (!(array instanceof Float32Array)) return;
		for (let i = 0; i < array.length; i++) if (!Number.isFinite(array[i])) array[i] = 0;
	}
	// plugins/asset-browser/src/model.worker.ts
	/** Reads models and pictures away from the window, which stays free to draw. */
	var scope = self;
	var asked = /* @__PURE__ */ new Map();
	var asks = 0;
	scope.onmessage = (event) => {
		if ("job" in event.data) work(event.data.job);
		else {
			asked.get(event.data.ask)?.(event.data.found);
			asked.delete(event.data.ask);
		}
	};
	var ask = (path) => new Promise((resolve) => {
		asked.set(++asks, resolve);
		scope.postMessage({
			want: path,
			ask: asks
		});
	});
	async function work(job) {
		scope.postMessage({ started: true });
		try {
			const buffer = await job.blob.arrayBuffer();
			if (job.kind === "model") {
				const { model, transfer } = packModel(await parseModel(job.format, job.name, buffer, ask));
				scope.postMessage({ model }, transfer);
			} else {
				const full = decodePicture(job.ext, buffer);
				const decoded = "blocks" in full ? full : shrink(full, job.side);
				const encoded = job.encode ? await encode(decoded).catch(() => null) : null;
				if (encoded) scope.postMessage({ decoded: encoded });
				else scope.postMessage({ decoded }, ["blocks" in decoded ? decoded.blocks.buffer : decoded.data.buffer]);
			}
		} catch (error) {
			scope.postMessage({
				failed: sentence(error),
				lacks: lacksOf(error),
				own: error instanceof ReferenceError || error instanceof DOMException && error.name === "DataCloneError"
			});
		}
	}
	async function encode(decoded) {
		if ("blocks" in decoded || typeof OffscreenCanvas === "undefined") return null;
		const { width, height, data } = decoded;
		const canvas = new OffscreenCanvas(width, height);
		const context = canvas.getContext("2d");
		if (!context) return null;
		context.putImageData(new ImageData(data, width, height), 0, 0);
		const blob = await canvas.convertToBlob({ type: "image/png" });
		return {
			width,
			height,
			alpha: !opaque(data),
			blob
		};
	}
})();
