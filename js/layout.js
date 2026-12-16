/* 자리 배치와 치수. 길이는 미터, 테이블 윗면이 y = 0 이다. */
import * as THREE from 'three';

export const FELT_R = 0.94;      // 천 반지름
export const RAIL_R = 1.02;      // 팔걸이 가운데
export const RAIL_OUT = 1.1;     // 팔걸이 바깥
export const FLOOR_Y = -0.76;
export const SEAT_R = 1.33;      // 상대 몸통 중심까지
let ANG = [180, -38, 0, 38];     // 자리마다 맞은편(-Z)에서 잰 각도. 0 = 나, 1번부터 왼쪽에서 오른쪽으로

/* n명이 앉고, 상대끼리는 deg도씩 벌어진다. 세로 화면에서는 더 모아 앉힌다 */
export function setSeats(n, deg) { ANG = [180]; for (let i = 1; i < n; i++) ANG.push((i - n / 2) * deg); }

export const CARD_W = 0.088, CARD_H = 0.124, CARD_T = 0.0012;
export const CHIP_R = 0.029, CHIP_T = 0.0054;

export const CAM_HOME = new THREE.Vector3(0, 0.62, 1.62);
export const CAM_LOOK = new THREE.Vector3(0, 0.2, -0.55);

const deg = Math.PI / 180;

/* 자리 i의 몸통 중심 */
export function seatPos(i, r = SEAT_R) {
  const a = ANG[i] * deg;
  return new THREE.Vector3(Math.sin(a) * r, 0, -Math.cos(a) * r);
}

/* 자리에서 테이블 가운데를 보는 방향 (단위 벡터, 수평) */
export function seatFwd(i) {
  const p = seatPos(i, 1);
  return new THREE.Vector3(-p.x, 0, -p.z).normalize();
}

/* 자리에서 본 오른쪽 */
export function seatRight(i) {
  const f = seatFwd(i);
  return new THREE.Vector3(-f.z, 0, f.x);
}

/* 인물이 바라볼 각도: 옆자리는 테이블 가운데보다 내 쪽으로 조금 더 튼다 */
export function seatYaw(i) {
  const p = seatPos(i);
  const aim = new THREE.Vector3(0, 0, 0.55);
  return Math.atan2(aim.x - p.x, aim.z - p.z);
}

/* 테이블 위의 자리별 지점: 가장자리에서 가운데 쪽으로 fwd, 그 자리의 오른쪽으로 side */
export function seatSpot(i, fwd, side = 0, y = 0) {
  const edge = seatPos(i, FELT_R);
  const f = seatFwd(i), r = seatRight(i);
  return new THREE.Vector3(edge.x + f.x * fwd + r.x * side, y, edge.z + f.z * fwd + r.z * side);
}
