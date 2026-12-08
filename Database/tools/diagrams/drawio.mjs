/**
 * Bộ dựng file draw.io (mxGraph XML) tối giản: trang, hình, cạnh, lifeline, lớp UML.
 * Nhãn dùng HTML (html=1) → xuống dòng bằng <br>, ký tự & viết là &amp;.
 */
const xmlEsc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const C = {
  public:   { fill: '#dae8fc', stroke: '#6c8ebf' },
  resident: { fill: '#d5e8d4', stroke: '#82b366' },
  operator: { fill: '#ffe6cc', stroke: '#d79b00' },
  admin:    { fill: '#f8cecc', stroke: '#b85450' },
  device:   { fill: '#e1d5e7', stroke: '#9673a6' },
  system:   { fill: '#f5f5f5', stroke: '#666666' },
  db:       { fill: '#fff2cc', stroke: '#d6b656' },
  white:    { fill: '#ffffff', stroke: '#000000' },
};
export const col = (c) => `fillColor=${c.fill};strokeColor=${c.stroke};`;

export const S = {
  box: 'rounded=1;whiteSpace=wrap;html=1;arcSize=12;',
  action: 'rounded=1;whiteSpace=wrap;html=1;arcSize=40;fontSize=12;',
  text: 'text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=11;',
  note: 'shape=note;whiteSpace=wrap;html=1;size=14;align=left;spacingLeft=6;fontSize=11;fillColor=#fff2cc;strokeColor=#d6b656;',
  arrow: 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;fontSize=11;',
  line: 'html=1;endArrow=none;',
};

export class Page {
  constructor(name, width = 1600, height = 1200) {
    Object.assign(this, { name, width, height, cells: [], n: 0 });
  }

  nextId() { return `${this.name.replace(/\W+/g, '').slice(0, 6)}-${++this.n}`; }

  /** Hình (vertex). Trả id. */
  v(label, x, y, w, h, style, parent = '1') {
    const id = this.nextId();
    this.cells.push(`<mxCell id="${id}" value="${xmlEsc(label)}" style="${style}" vertex="1" parent="${parent}">` +
      `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`);
    return id;
  }

  /** Cạnh nối 2 hình. pts: điểm gấp [[x,y],...] */
  e(src, tgt, label = '', style = S.arrow, pts = []) {
    const id = this.nextId();
    const arr = pts.length ? `<Array as="points">${pts.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>` : '';
    this.cells.push(`<mxCell id="${id}" value="${xmlEsc(label)}" style="${style}" edge="1" parent="1" source="${src}" target="${tgt}">` +
      `<mxGeometry relative="1" as="geometry">${arr}</mxGeometry></mxCell>`);
    return id;
  }

  /** Cạnh tự do theo toạ độ (dùng cho thông điệp sequence). */
  free(x1, y1, x2, y2, label, style, pts = []) {
    const id = this.nextId();
    const arr = pts.length ? `<Array as="points">${pts.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>` : '';
    this.cells.push(`<mxCell id="${id}" value="${xmlEsc(label)}" style="${style}" edge="1" parent="1">` +
      `<mxGeometry relative="1" as="geometry"><mxPoint x="${x1}" y="${y1}" as="sourcePoint"/>` +
      `<mxPoint x="${x2}" y="${y2}" as="targetPoint"/>${arr}</mxGeometry></mxCell>`);
    return id;
  }

  /** Nhãn hai đầu cạnh (bội số quan hệ). */
  ends(edgeId, src, tgt) {
    const lab = (val, x, align) => {
      const id = this.nextId();
      this.cells.push(`<mxCell id="${id}" value="${xmlEsc(val)}" style="edgeLabel;resizable=0;html=1;align=${align};verticalAlign=bottom;fontSize=11;" vertex="1" connectable="0" parent="${edgeId}">` +
        `<mxGeometry x="${x}" relative="1" as="geometry"><mxPoint x="${x < 0 ? 6 : -6}" y="-2" as="offset"/></mxGeometry></mxCell>`);
    };
    if (src) lab(src, -1, 'left');
    if (tgt) lab(tgt, 1, 'right');
  }

  /** Lớp UML: tên + thuộc tính + phương thức. */
  cls(name, attrs, ops, x, y, w, color = C.white, head = 40) {
    const lh = 15;
    const ah = attrs.length * lh + 10;
    const oh = ops.length ? ops.length * lh + 10 : 0;
    const h = head + ah + (ops.length ? 8 + oh : 0);
    const id = this.v(name, x, y, w, h,
      `swimlane;fontStyle=0;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=${head};horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;html=1;fontSize=12;${col(color)}`);
    const t = 'text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;html=1;fontSize=11;';
    this.v(attrs.join('<br>'), 0, head, w, ah, t, id);
    if (ops.length) {
      this.v('', 0, head + ah, w, 8, 'line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;', id);
      this.v(ops.join('<br>'), 0, head + ah + 8, w, oh, t, id);
    }
    return { id, x, y, w, h };
  }

  xml() {
    return `<diagram id="${xmlEsc(this.name.replace(/\W+/g, '-'))}" name="${xmlEsc(this.name)}">` +
      `<mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${this.width}" pageHeight="${this.height}" math="0" shadow="0">` +
      `<root><mxCell id="0"/><mxCell id="1" parent="0"/>${this.cells.join('')}</root></mxGraphModel></diagram>`;
  }
}

export const mxfile = (pages) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="ParkGo3D generator" version="24.7.0">${pages.map((p) => p.xml()).join('')}</mxfile>\n`;

/* ------------------------------------------------------------------ */
/* Sơ đồ tuần tự: lifeline + thông điệp + khung alt/opt               */
/* ------------------------------------------------------------------ */
export class Sequence {
  constructor(page, participants, { top = 60, gap = 250, left = 40, step = 38 } = {}) {
    Object.assign(this, { page, top, step, y: top + 80, n: 0 });
    this.x = {};
    this.boxes = [];
    participants.forEach(([key, label, color], i) => {
      const cx = left + 80 + i * gap;
      this.x[key] = cx;
      this.boxes.push({ label, color, cx });
    });
  }

  /** Thông điệp đồng bộ (ret=false) hoặc trả về (ret=true). */
  msg(from, to, label, ret = false) {
    const x1 = this.x[from], x2 = this.x[to];
    this.y += this.step;
    const txt = ret ? label : `${++this.n}: ${label}`;
    if (from === to) {
      this.page.free(x1, this.y, x1, this.y + 18, txt,
        'html=1;endArrow=block;endFill=1;fontSize=11;align=left;spacingLeft=4;verticalAlign=middle;',
        [[x1 + 40, this.y], [x1 + 40, this.y + 18]]);
      this.y += 18;
      return;
    }
    this.page.free(x1, this.y, x2, this.y, txt, ret
      ? 'html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;fontSize=11;fontColor=#555555;'
      : 'html=1;verticalAlign=bottom;endArrow=block;endFill=1;fontSize=11;');
  }

  /** Khung kết hợp (alt/opt/loop). Gọi begin trước, end sau các thông điệp. */
  begin(kind, guard, fromKey, toKey) {
    this.frame = { kind, x1: this.x[fromKey] - 110, x2: this.x[toKey] + 130, y: this.y + 14, guards: [[guard, this.y + 14]] };
    this.y += 26;
  }
  else(guard) {
    this.y += 16;
    this.frame.guards.push([guard, this.y]);
    this.frame.splits = [...(this.frame.splits ?? []), this.y];
    this.y += 10;
  }
  end() {
    const f = this.frame;
    this.y += 20;
    this.page.v(f.kind, f.x1, f.y, f.x2 - f.x1, this.y - f.y, 'shape=umlFrame;whiteSpace=wrap;html=1;width=46;height=22;fontStyle=1;fillColor=none;');
    f.guards.forEach(([g, gy]) => this.page.v(g, f.x1 + 52, gy + 2, 260, 18, 'text;html=1;fontSize=11;fontStyle=2;align=left;verticalAlign=top;'));
    (f.splits ?? []).forEach((sy) => this.page.free(f.x1, sy, f.x2, sy, '', 'html=1;endArrow=none;dashed=1;'));
    this.frame = null;
    this.y += 6;
  }

  /** Vẽ lifeline sau cùng để biết chiều cao. */
  finish() {
    const h = this.y - this.top + 60;
    for (const b of this.boxes) {
      this.page.v(b.label, b.cx - 80, this.top, 160, h,
        `shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=0;collapsible=0;recursiveResize=0;outlineConnect=0;size=56;fontSize=12;${col(b.color)}`);
    }
    // đưa lifeline xuống dưới cùng (vẽ trước các thông điệp)
    const lifelines = this.page.cells.splice(this.page.cells.length - this.boxes.length);
    this.page.cells.unshift(...lifelines);
    this.page.height = this.y + 120;
    this.page.width = Math.max(this.page.width, Math.max(...this.boxes.map((b) => b.cx)) + 420);
  }
}
