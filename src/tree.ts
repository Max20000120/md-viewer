export interface TreeNode {
  name: string;
  path: string;
  dir: boolean;
  children: TreeNode[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class FileTree {
  private open = new Set<string>();
  private nodes: TreeNode[] = [];
  private active = "";

  constructor(private host: HTMLElement, private onPick: (path: string) => void) {}

  setNodes(nodes: TreeNode[]) {
    this.nodes = nodes;
    this.render();
  }

  setActive(path: string) {
    this.active = path;
    const reveal = (nodes: TreeNode[]): boolean =>
      nodes.some((n) => {
        if (!n.dir) return same(n.path, path);
        const inside = reveal(n.children);
        if (inside) this.open.add(n.path);
        return inside;
      });
    reveal(this.nodes);
    this.render();
    this.host.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }

  private render() {
    const top = this.host.scrollTop;
    this.host.replaceChildren(this.list(this.nodes, 0));
    this.host.scrollTop = top;
  }

  private list(nodes: TreeNode[], depth: number): HTMLElement {
    const ul = document.createElement("ul");
    for (const node of nodes) {
      const li = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      row.title = node.path;
      row.style.paddingLeft = `${10 + depth * 14}px`;
      row.className = node.dir ? "dir" : "file";
      const name = document.createElement("span");
      name.textContent = node.name;
      row.append(name);
      li.append(row);
      if (node.dir) {
        const isOpen = this.open.has(node.path);
        row.setAttribute("aria-expanded", String(isOpen));
        row.addEventListener("click", () => {
          if (isOpen) this.open.delete(node.path);
          else this.open.add(node.path);
          this.render();
        });
        if (isOpen) li.append(this.list(node.children, depth + 1));
      } else {
        if (same(node.path, this.active)) {
          row.classList.add("active");
          row.setAttribute("aria-current", "page");
        }
        row.addEventListener("click", () => this.onPick(node.path));
      }
      ul.append(li);
    }
    return ul;
  }
}
