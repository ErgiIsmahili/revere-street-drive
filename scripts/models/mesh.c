// The slow parts of kit.py: making meshes simpler, finding what can be seen from outside, and packing the
// result the way the EXT_meshopt_compression glTF extension describes. kit.py compiles this with gcc.
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
typedef uint8_t u8;
typedef uint32_t u32;

// --- Packing vertices: each byte of a vertex is stored as the difference to the one before, 16 at a time ---
static u8* pack_group(u8* out, const u8* v, int bits) {
  if (bits == 0) return out;
  if (bits == 8) { memcpy(out, v, 16); return out + 16; }
  int per = 8 / bits;
  u8 top = (1 << bits) - 1;
  for (int i = 0; i < 16; i += per) {
    u8 b = 0;
    for (int k = 0; k < per; k++) b = (b << bits) | (v[i + k] >= top ? top : v[i + k]);
    *out++ = b;
  }
  for (int i = 0; i < 16; i++) if (v[i] >= top) *out++ = v[i];
  return out;
}

static int group_size(const u8* v, int bits) {
  if (bits == 0) { for (int i = 0; i < 16; i++) if (v[i]) return 1000; return 0; }
  if (bits == 8) return 16;
  int n = 2 * bits;
  for (int i = 0; i < 16; i++) n += v[i] >= (1 << bits) - 1;
  return n;
}

int pack_vertices(const u8* v, int count, int size, u8* out) {
  static const int BITS[4] = {0, 2, 4, 8};
  u8 *at = out, last[256], diff[272];
  *at++ = 0xa0;
  memcpy(last, v, size);
  int block = (8192 / size) & ~15;
  if (block > 256) block = 256;
  for (int from = 0; from < count; from += block) {
    int n = count - from < block ? count - from : block, padded = (n + 15) & ~15;
    for (int k = 0; k < size; k++) {
      u8 p = last[k];
      memset(diff, 0, sizeof diff);
      for (int i = 0; i < n; i++) {
        u8 now = v[(from + i) * size + k], d = now - p;
        diff[i] = (d << 1) ^ (u8)-(d >> 7);
        p = now;
      }
      u8* head = at;
      int heads = (padded / 16 + 3) / 4;
      memset(head, 0, heads);
      at += heads;
      for (int i = 0; i < padded; i += 16) {
        int best = 3;
        for (int b = 0; b < 3; b++) if (group_size(diff + i, BITS[b]) < group_size(diff + i, BITS[best])) best = b;
        head[i / 64] |= best << ((i / 16 % 4) * 2);
        at = pack_group(at, diff + i, BITS[best]);
      }
    }
    memcpy(last, v + (from + n - 1) * size, size);
  }
  if (size < 32) { memset(at, 0, 32 - size); at += 32 - size; }
  memcpy(at, v, size);
  return (int)(at + size - out);
}

// --- Packing triangles: most share an edge with one just before, and corners are mostly recent or new ---
static u8* put_delta(u8* out, u32 v, u32 last) {
  u32 d = v - last, z = (d << 1) ^ (u32)-(int)(d >> 31);
  do { *out++ = (z & 127) | (z > 127 ? 128 : 0); z >>= 7; } while (z);
  return out;
}

int pack_triangles(const u32* in, int count, u8* out) {
  static const u8 COMMON[16] = {0x00, 0x76, 0x87, 0x56, 0x67, 0x78, 0xa9, 0x86, 0x65, 0x89, 0x68, 0x98, 0x01, 0x69, 0, 0};
  u32 edge[16][2], recent[16], next = 0, last = 0;
  int e = 0, r = 0;
  memset(edge, -1, sizeof edge);
  memset(recent, -1, sizeof recent);
  u8 *code = out + 1, *data = code + count / 3;
  out[0] = 0xe1;
#define ADD_EDGE(x, y) (edge[e][0] = x, edge[e][1] = y, e = (e + 1) & 15)
#define ADD_RECENT(x) (recent[r] = x, r = (r + 1) & 15)
  for (int i = 0; i < count; i += 3) {
    int found = -1, turn = 0;
    for (int k = 0; k < 15 && found < 0; k++) {
      u32* x = edge[(e - 1 - k) & 15];
      for (int t = 0; t < 3; t++) if (x[0] == in[i + t] && x[1] == in[i + (t + 1) % 3]) { found = k; turn = t; break; }
    }
    if (found < 0) for (int t = 0; t < 3; t++) if (in[i + t] == next) { turn = t; break; }
    u32 a = in[i + turn], b = in[i + (turn + 1) % 3], c = in[i + (turn + 2) % 3];
    int fb = -1, fc = -1;
    for (int k = 15; k >= 0; k--) { u32 x = recent[(r - 1 - k) & 15]; if (x == b) fb = k; if (x == c) fc = k; }
    if (found >= 0) {
      int how = fc >= 1 && fc < 13 ? fc : c == next ? (next++, 0) : 15;
      if (how == 15) { if (c + 1 == last) how = 13, last = c; else if (c == last + 1) how = 14, last = c; }
      *code++ = (found << 4) | how;
      if (how == 15) data = put_delta(data, c, last), last = c;
      if (how == 0 || how >= 13) ADD_RECENT(c);
      ADD_EDGE(c, b);
      ADD_EDGE(a, c);
    } else {
      int ha = a == next ? (next++, 0) : 15;
      int hb = fb >= 0 && fb < 14 ? fb + 1 : b == next ? (next++, 0) : 15;
      int hc = fc >= 0 && fc < 14 ? fc + 1 : c == next ? (next++, 0) : 15;
      u8 both = (hb << 4) | hc;
      int known = -1;
      for (int k = 0; k < 14; k++) if (COMMON[k] == both) { known = k; break; }
      if (ha == 0 && known >= 0) *code++ = 0xf0 | known;
      else { *code++ = 0xf0 | 14 | ha; *data++ = both; }
      if (ha == 15) data = put_delta(data, a, last), last = a;
      if (hb == 15) data = put_delta(data, b, last), last = b;
      if (hc == 15) data = put_delta(data, c, last), last = c;
      ADD_RECENT(a);
      if (hb == 0 || hb == 15) ADD_RECENT(b);
      if (hc == 0 || hc == 15) ADD_RECENT(c);
      ADD_EDGE(b, a);
      ADD_EDGE(c, b);
      ADD_EDGE(a, c);
    }
  }
  memcpy(data, COMMON, 16);
  return (int)(data + 16 - out);
}

/** Puts triangles that share corners next to each other, which packs better and draws faster. */
void order_triangles(u32* idx, int nt, int nv) {
  int *from = calloc(nv + 1, 4), *adj = malloc(nt * 12), *live = calloc(nv, 4), *stamp = calloc(nv, 4), *stack = malloc(nt * 12 + 4);
  u32* out = malloc(nt * 12);
  u8* done = calloc(nt, 1);
  for (int i = 0; i < nt * 3; i++) from[idx[i] + 1]++, live[idx[i]]++;
  for (int i = 0; i < nv; i++) from[i + 1] += from[i];
  int* fill = malloc((size_t)nv * 4);
  memcpy(fill, from, (size_t)nv * 4);
  for (int i = 0; i < nt * 3; i++) adj[fill[idx[i]]++] = i / 3;
  int time = 17, top = 0, n = 0, scan = 0, at = nt ? (int)idx[0] : -1;
  while (at >= 0) {
    int first = top;
    for (int j = from[at]; j < from[at + 1]; j++) {
      int t = adj[j];
      if (done[t]) continue;
      done[t] = 1;
      for (int k = 0; k < 3; k++) {
        u32 v = idx[t * 3 + k];
        out[n * 3 + k] = v;
        stack[top++] = v;
        live[v]--;
        if (time - stamp[v] > 16) stamp[v] = time++;
      }
      n++;
    }
    int best = -1, score = -1;
    for (int j = first; j < top; j++) {
      int v = stack[j];
      if (live[v] <= 0) continue;
      int s = time - stamp[v] + 2 * live[v] <= 16 ? time - stamp[v] : 0;
      if (s > score) score = s, best = v;
    }
    while (best < 0 && top > 0) { int v = stack[--top]; if (live[v] > 0) best = v; }
    while (best < 0 && scan < nv) { if (live[scan] > 0) best = scan; scan++; }
    at = best;
  }
  memcpy(idx, out, nt * 12);
  free(from); free(adj); free(live); free(stamp); free(stack); free(out); free(done); free(fill);
}

// --- Simplifying: corners move onto a neighbor, cheapest first ---
// The cost of a move is how far the surface shifts (meters squared) plus how much its shading and texture shift.
typedef struct { double m[10], w; } Quad;  // xx xy xz x yy yz y zz z 1

static void add_plane(Quad* q, const double* n, double d, double w) {
  double v[4] = {n[0], n[1], n[2], d};
  int k = 0;
  for (int i = 0; i < 4; i++) for (int j = i; j < 4; j++) q->m[k++] += w * v[i] * v[j];
}

static double at_point(const Quad* q, const float* p) {
  double x = p[0], y = p[1], z = p[2];
  const double* m = q->m;
  return x * (m[0] * x + 2 * (m[1] * y + m[2] * z + m[3])) + y * (m[4] * y + 2 * (m[5] * z + m[6])) + z * (m[7] * z + 2 * m[8]) + m[9];
}

/** A triangle's area times how much shading and texture change across it. `reach` grows to its longest side. */
static double blur(const float** p, const float** f, int nA, double* reach) {
  double u[3], v[3], most = 0;
  for (int k = 0; k < 3; k++) u[k] = p[1][k] - p[0][k], v[k] = p[2][k] - p[0][k];
  for (int k = 0; k < 3; k++) {
    double d = 0, l = 0;
    for (int j = 0; j < nA; j++) { double x = f[k][j] - f[(k + 1) % 3][j]; d += x * x; }
    for (int j = 0; j < 3; j++) { double x = p[k][j] - p[(k + 1) % 3][j]; l += x * x; }
    if (d > most) most = d;
    if (l > *reach * *reach) *reach = sqrt(l);
  }
  double x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0];
  return sqrt((x * x + y * y + z * z) * most) / 2;
}

typedef struct { float cost; int a, b; } Move;
static int by_cost(const void* x, const void* y) { float d = ((Move*)x)->cost - ((Move*)y)->cost; return d < 0 ? -1 : d > 0; }

/**
 * spot: vertices with the same number are at the same place (a crease or a texture seam runs through them).
 * attr: nA numbers per vertex that should stay right too, already weighted (meters per unit).
 * smooth: how many limits wide a change in those numbers may be drawn out, in the same weighted units.
 * Stops at `target` triangles or when every move left costs more than `limit` meters. Returns the triangles left.
 */
int simplify(const float* pos, const int* spot, const float* attr, int nA, double smooth, int nv, u32* idx, int nt, int target, double limit) {
  int ns = 0;
  for (int i = 0; i < nv; i++) if (spot[i] >= ns) ns = spot[i] + 1;
  float* at = malloc(ns * 12);
  for (int i = 0; i < nv; i++) memcpy(at + spot[i] * 3, pos + i * 3, 12);
  Quad *q = calloc(ns, sizeof(Quad)), *qa = calloc(nv, sizeof(Quad));
  double* grad = calloc((size_t)nv * (nA ? nA : 1) * 4, 8);
  int *st = malloc((ns + 1) * 4), *adj = malloc(nt * 12), *fill = malloc(ns * 4), *to = malloc(nv * 4);
  u8 *lock = malloc(ns), *edge = malloc(ns);
  Move* mv = malloc(sizeof(Move) * nt * 6);
#define SPOT(t, k) spot[idx[(t) * 3 + (k)]]
#define FANS() do { memset(st, 0, (ns + 1) * 4); for (int i = 0; i < nt * 3; i++) st[spot[idx[i]] + 1]++; for (int i = 0; i < ns; i++) st[i + 1] += st[i]; \
    memcpy(fill, st, ns * 4); for (int i = 0; i < nt * 3; i++) adj[fill[spot[idx[i]]]++] = i / 3; } while (0)
  FANS();
  for (int t = 0; t < nt; t++) {
    const float *a = at + SPOT(t, 0) * 3, *b = at + SPOT(t, 1) * 3, *c = at + SPOT(t, 2) * 3;
    double u[3], v[3], n[3];
    for (int i = 0; i < 3; i++) u[i] = b[i] - a[i], v[i] = c[i] - a[i];
    n[0] = u[1] * v[2] - u[2] * v[1]; n[1] = u[2] * v[0] - u[0] * v[2]; n[2] = u[0] * v[1] - u[1] * v[0];
    double two = sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    if (two < 1e-14) continue;
    for (int i = 0; i < 3; i++) n[i] /= two;
    double w = two * 0.5, d = -(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]);
    for (int k = 0; k < 3; k++) { Quad* s = q + SPOT(t, k); add_plane(s, n, d, w); s->w += w; }
    // How each number changes across the triangle, as a plane over space
    double uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], den = uu * vv - uv * uv;
    if (den > 1e-24) for (int j = 0; j < nA; j++) {
      double f0 = attr[idx[t * 3] * nA + j], f1 = attr[idx[t * 3 + 1] * nA + j] - f0, f2 = attr[idx[t * 3 + 2] * nA + j] - f0, g[4];
      double s = (vv * f1 - uv * f2) / den, r = (uu * f2 - uv * f1) / den;
      for (int i = 0; i < 3; i++) g[i] = s * u[i] + r * v[i];
      g[3] = f0 - g[0] * a[0] - g[1] * a[1] - g[2] * a[2];
      for (int k = 0; k < 3; k++) {
        int x = idx[t * 3 + k];
        add_plane(qa + x, g, g[3], w);
        for (int i = 0; i < 4; i++) grad[(x * nA + j) * 4 + i] += w * g[i];
      }
    }
    for (int k = 0; k < 3; k++) qa[idx[t * 3 + k]].w += w;
    // Open edges hold their line
    for (int k = 0; k < 3; k++) {
      int x = SPOT(t, k), y = SPOT(t, (k + 1) % 3), uses = 0;
      for (int j = st[x]; j < st[x + 1]; j++) for (int m = 0; m < 3; m++) if (SPOT(adj[j], m) == y) uses++;
      if (uses != 1) continue;
      double e[3], m[3], l = 0;
      for (int i = 0; i < 3; i++) e[i] = at[y * 3 + i] - at[x * 3 + i], l += e[i] * e[i];
      m[0] = e[1] * n[2] - e[2] * n[1]; m[1] = e[2] * n[0] - e[0] * n[2]; m[2] = e[0] * n[1] - e[1] * n[0];
      double len = sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
      if (len < 1e-12) continue;
      for (int i = 0; i < 3; i++) m[i] /= len;
      double dd = -(m[0] * at[x * 3] + m[1] * at[x * 3 + 1] + m[2] * at[x * 3 + 2]);
      add_plane(q + x, m, dd, l * 2); add_plane(q + y, m, dd, l * 2);
    }
  }
  double lim = limit * limit;
  while (nt > target) {
    FANS();
    memset(edge, 0, ns);
    for (int t = 0; t < nt; t++) for (int k = 0; k < 3; k++) {
      int x = SPOT(t, k), y = SPOT(t, (k + 1) % 3), uses = 0;
      for (int j = st[x]; j < st[x + 1]; j++) for (int m = 0; m < 3; m++) if (SPOT(adj[j], m) == y) uses++;
      if (uses == 1) edge[x] = edge[y] = 1;
    }
    int nm = 0;
    for (int t = 0; t < nt; t++) for (int k = 0; k < 6; k++) {
      int va = idx[t * 3 + k % 3], vb = idx[t * 3 + (k < 3 ? (k + 1) % 3 : (k + 2) % 3)], a = spot[va], b = spot[vb];
      if (a == b || (edge[a] && !edge[b])) continue;
      Quad s = q[a];
      double w = s.w + q[b].w, e = (fabs(at_point(&s, at + b * 3)) + fabs(at_point(q + b, at + b * 3))) / (w > 1e-12 ? w : 1e-12), shade = 0;
      const float* p = at + b * 3;
      shade = at_point(qa + va, p);
      for (int j = 0; j < nA; j++) {
        double f = attr[vb * nA + j];
        const double* g = grad + (va * nA + j) * 4;
        shade += f * (f * qa[va].w - 2 * (g[0] * p[0] + g[1] * p[1] + g[2] * p[2] + g[3]));
      }
      e += fabs(shade) / (qa[va].w > 1e-12 ? qa[va].w : 1e-12);
      if (e < lim) mv[nm++] = (Move){(float)e, va, vb};
    }
    if (!nm) break;
    qsort(mv, nm, sizeof(Move), by_cost);
    for (int i = 0; i < nv; i++) to[i] = i;
    memset(lock, 0, ns);
    int gone = 0, moved = 0, want = nt - target;
    float most = mv[nm / 5 > 40 ? nm / 5 : nm - 1].cost * 1.5f;
    for (int i = 0; i < nm && gone < want && mv[i].cost <= most; i++) {
      int a = spot[mv[i].a], b = spot[mv[i].b], wa[24], wb[24], nw = 0, ok = 1, drop = 0;
      if (lock[a] || lock[b]) continue;
      // Every vertex at this spot needs one to go to, along an edge they share
      for (int j = st[a]; j < st[a + 1] && ok; j++) {
        int x = -1, y = -1, f = -1;
        for (int k = 0; k < 3; k++) { int v = idx[adj[j] * 3 + k]; if (spot[v] == a) x = v; else if (spot[v] == b) y = v; }
        for (int k = 0; k < nw; k++) if (wa[k] == x) f = k;
        if (f < 0) { if (nw == 24) { ok = 0; break; } f = nw++; wa[f] = x; wb[f] = -1; }
        if (y >= 0) { drop++; if (wb[f] < 0) wb[f] = y; else if (wb[f] != y) ok = 0; }
      }
      for (int k = 0; k < nw; k++) if (wb[k] < 0) ok = 0;
      if (!ok || !drop || (edge[a] && drop != 1)) continue;
      // Shading that changes within a few millimeters, as along a crease, may not be drawn out over a whole panel
      double smear = 0, reach = 0;
      for (int j = st[a]; j < st[a + 1] && ok && nA; j++) {
        const float *p[3], *m[3], *f[3], *g[3];
        int has = 0;
        for (int k = 0; k < 3; k++) {
          int v = idx[adj[j] * 3 + k], s = spot[v];
          has |= s == b;
          p[k] = m[k] = at + s * 3;
          f[k] = g[k] = attr + (size_t)v * nA;
          if (s == a) { m[k] = at + b * 3; for (int z = 0; z < nw; z++) if (wa[z] == v) g[k] = attr + (size_t)wb[z] * nA; }
        }
        smear -= blur(p, f, nA, &reach);
        if (!has) smear += blur(m, g, nA, &reach);
      }
      if (smear > smooth * limit * reach) continue;
      // No triangle may flip or collapse to a needle
      for (int j = st[a]; j < st[a + 1] && ok; j++) {
        const float *p[3], *m[3];
        int has = 0;
        for (int k = 0; k < 3; k++) { int s = SPOT(adj[j], k); if (s == b) has = 1; p[k] = at + s * 3; m[k] = s == a ? at + b * 3 : p[k]; }
        if (has) continue;
        double n0[3], n1[3];
        for (int z = 0; z < 2; z++) {
          const float** o = z ? m : p;
          double *n = z ? n1 : n0, u[3], v[3];
          for (int k = 0; k < 3; k++) u[k] = o[1][k] - o[0][k], v[k] = o[2][k] - o[0][k];
          n[0] = u[1] * v[2] - u[2] * v[1]; n[1] = u[2] * v[0] - u[0] * v[2]; n[2] = u[0] * v[1] - u[1] * v[0];
        }
        double l0 = sqrt(n0[0] * n0[0] + n0[1] * n0[1] + n0[2] * n0[2]), l1 = sqrt(n1[0] * n1[0] + n1[1] * n1[1] + n1[2] * n1[2]);
        // Those narrower than the limit are only the rounding of an edge, and may turn as they like
        double side = 0;
        for (int k = 0; k < 3; k++) { double l = 0; for (int z = 0; z < 3; z++) { double d = p[k][z] - p[(k + 1) % 3][z]; l += d * d; } if (l > side) side = l; }
        if (l0 < limit * sqrt(side)) continue;
        if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.5 * l0 * l1 || l1 < 1e-12) ok = 0;
      }
      if (!ok) continue;
      for (int k = 0; k < nw; k++) {
        int x = wa[k], y = wb[k];
        to[x] = y;
        for (int j = 0; j < 10; j++) qa[y].m[j] += qa[x].m[j];
        qa[y].w += qa[x].w;
        for (int j = 0; j < nA * 4; j++) grad[(size_t)y * nA * 4 + j] += grad[(size_t)x * nA * 4 + j];
      }
      for (int j = 0; j < 10; j++) q[b].m[j] += q[a].m[j];
      q[b].w += q[a].w;
      for (int j = st[a]; j < st[a + 1]; j++) for (int k = 0; k < 3; k++) lock[SPOT(adj[j], k)] = 1;
      for (int j = st[b]; j < st[b + 1]; j++) for (int k = 0; k < 3; k++) lock[SPOT(adj[j], k)] = 1;
      gone += drop;
      moved++;
    }
    if (!moved) break;
    int n = 0;
    for (int t = 0; t < nt; t++) {
      u32 a = to[idx[t * 3]], b = to[idx[t * 3 + 1]], c = to[idx[t * 3 + 2]];
      if (spot[a] == spot[b] || spot[b] == spot[c] || spot[a] == spot[c]) continue;
      idx[n * 3] = a; idx[n * 3 + 1] = b; idx[n * 3 + 2] = c;
      n++;
    }
    nt = n;
  }
  free(at); free(q); free(qa); free(grad); free(st); free(adj); free(fill); free(to); free(lock); free(edge); free(mv);
  return nt;
}

// --- What can be seen ---
/**
 * Looks at the triangles from one side, without perspective, on a picture of size x size, and adds to `seen` how
 * many of its points each one covers. See-through ones (clear) are counted, but do not hide what is behind them.
 */
void look(const float* pos, const u32* idx, const u8* clear, int nt, const float* view, int size, u32* seen) {
  float* depth = malloc((size_t)size * size * 4);
  int* who = malloc((size_t)size * size * 4);
  for (int i = 0; i < size * size; i++) depth[i] = 1e30f, who[i] = -1;
  for (int pass = 0; pass < 2; pass++) for (int t = 0; t < nt; t++) {
    if (clear[t] != pass) continue;
    float s[3][3];
    for (int k = 0; k < 3; k++) { const float* p = pos + idx[t * 3 + k] * 3; for (int r = 0; r < 3; r++) s[k][r] = view[r * 4] * p[0] + view[r * 4 + 1] * p[1] + view[r * 4 + 2] * p[2] + view[r * 4 + 3]; }
    float area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]);
    if (fabsf(area) < 1e-9f) continue;
    float x0 = fminf(s[0][0], fminf(s[1][0], s[2][0])), x1 = fmaxf(s[0][0], fmaxf(s[1][0], s[2][0])), y0 = fminf(s[0][1], fminf(s[1][1], s[2][1])), y1 = fmaxf(s[0][1], fmaxf(s[1][1], s[2][1]));
    int ix0 = x0 < 0 ? 0 : (int)x0, ix1 = x1 > size - 1 ? size - 1 : (int)x1, iy0 = y0 < 0 ? 0 : (int)y0, iy1 = y1 > size - 1 ? size - 1 : (int)y1;
    for (int y = iy0; y <= iy1; y++) for (int x = ix0; x <= ix1; x++) {
      float px = x + 0.5f, py = y + 0.5f;
      float b = ((px - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (py - s[0][1])) / area, c = ((s[1][0] - s[0][0]) * (py - s[0][1]) - (px - s[0][0]) * (s[1][1] - s[0][1])) / area;
      if (b < 0 || c < 0 || b + c > 1) continue;
      float z = s[0][2] + b * (s[1][2] - s[0][2]) + c * (s[2][2] - s[0][2]);
      int i = y * size + x;
      if (pass) { if (z < depth[i] + 1e-3f) seen[t]++; }
      else if (z < depth[i]) depth[i] = z, who[i] = t;
    }
  }
  for (int i = 0; i < size * size; i++) if (who[i] >= 0) seen[who[i]]++;
  free(depth);
  free(who);
}

/** How open each point is, 0 to 1: the share of the views in which nothing stands in front of it. */
void openness(const float* pos, const u32* idx, const u8* clear, int nt, const float* points, const float* normals, int np, const float* view, const float* dir, int size, float* open, float* total) {
  float* depth = malloc((size_t)size * size * 4);
  for (int i = 0; i < size * size; i++) depth[i] = 1e30f;
  for (int t = 0; t < nt; t++) {
    if (clear[t]) continue;
    float s[3][3];
    for (int k = 0; k < 3; k++) { const float* p = pos + idx[t * 3 + k] * 3; for (int r = 0; r < 3; r++) s[k][r] = view[r * 4] * p[0] + view[r * 4 + 1] * p[1] + view[r * 4 + 2] * p[2] + view[r * 4 + 3]; }
    float area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]);
    if (fabsf(area) < 1e-9f) continue;
    float x0 = fminf(s[0][0], fminf(s[1][0], s[2][0])), x1 = fmaxf(s[0][0], fmaxf(s[1][0], s[2][0])), y0 = fminf(s[0][1], fminf(s[1][1], s[2][1])), y1 = fmaxf(s[0][1], fmaxf(s[1][1], s[2][1]));
    int ix0 = x0 < 0 ? 0 : (int)x0, ix1 = x1 > size - 1 ? size - 1 : (int)x1, iy0 = y0 < 0 ? 0 : (int)y0, iy1 = y1 > size - 1 ? size - 1 : (int)y1;
    for (int y = iy0; y <= iy1; y++) for (int x = ix0; x <= ix1; x++) {
      float px = x + 0.5f, py = y + 0.5f;
      float b = ((px - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (py - s[0][1])) / area, c = ((s[1][0] - s[0][0]) * (py - s[0][1]) - (px - s[0][0]) * (s[1][1] - s[0][1])) / area;
      if (b < 0 || c < 0 || b + c > 1) continue;
      float z = s[0][2] + b * (s[1][2] - s[0][2]) + c * (s[2][2] - s[0][2]);
      if (z < depth[y * size + x]) depth[y * size + x] = z;
    }
  }
  for (int i = 0; i < np; i++) {
    const float *p = points + i * 3, *n = normals + i * 3;
    float facing = -(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]);
    if (facing <= 0) continue;
    float x = view[0] * p[0] + view[1] * p[1] + view[2] * p[2] + view[3], y = view[4] * p[0] + view[5] * p[1] + view[6] * p[2] + view[7], z = view[8] * p[0] + view[9] * p[1] + view[10] * p[2] + view[11];
    int ix = (int)x, iy = (int)y;
    total[i] += facing;
    if (ix < 0 || iy < 0 || ix >= size || iy >= size || z < depth[iy * size + ix] + 0.012f + 0.02f * (1 - facing)) open[i] += facing;
  }
  free(depth);
}
