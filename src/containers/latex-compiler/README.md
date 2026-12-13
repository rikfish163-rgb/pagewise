# Pagewise 云端 XeLaTeX 编译服务（VPS Docker 部署指南）

配合 Cloudflare Workers 免费版 + R2 免费缓存（10 GB / 0 流量费）使用：
- 首次编译由 VPS 容器在 `~0.8s` 内输出可复制文字的真矢量 PDF，并自动写入 R2；
- 同一份讲义/试卷二次下载直接命中 R2 缓存（`X-Latex-Cache: HIT`），不再访问 VPS。

## 1. 在 VPS 上启动容器（30 秒）

```bash
# 拉取代码或仅拷贝 src/containers/latex-compiler 目录到 VPS
cd src/containers/latex-compiler

# 生成随机高强度鉴权密钥（请妥善保存，第 3 步填进 Cloudflare）
echo "LATEX_COMPILER_SECRET=$(openssl rand -hex 32)" > .env
cat .env

# 构建并后台启动（只读根文件系统 + 丢弃全部 Linux Capabilities + 内存上限 1 GB）
docker compose up -d --build

# 本地健康检查
curl -s http://127.0.0.1:8080/health
```

## 2. 给 VPS 配 HTTPS 入口（二选一，均免费）

### 方式一：Cloudflare Tunnel（最推荐，VPS 无需开放任何公网端口）
1. 在 Cloudflare Zero Trust → **Networks → Tunnels** 创建一个免费 Tunnel，把子域名 `latex.htsjustin.com` 指向 `http://127.0.0.1:8080`。
2. 在 VPS 按页面提示运行 `cloudflared`（1 条命令）。
3. 你的编译地址就是：`https://latex.htsjustin.com`

### 方式二：Caddy 自动 HTTPS（若已把 `latex.htsjustin.com` A 记录解析到 VPS IP）
```caddyfile
latex.htsjustin.com {
  reverse_proxy 127.0.0.1:8080
}
```

## 3. 在 Cloudflare Workers 配置两个 Secret

打开 Cloudflare Dashboard → **Workers & Pages → `pagewise` → Settings → Variables and Secrets**，添加两项（类型选 **Secret**）：
- `LATEX_COMPILER_URL` = `https://latex.htsjustin.com`
- `LATEX_COMPILER_SECRET` = 第 1 步生成的 64 位十六进制密钥

配置完即时生效，无需重新部署 Worker！

## 4. 在线连通测试
```bash
curl -s https://latex.htsjustin.com/health
# 期望返回: {"ok":true,"engine":"xelatex","activeJobs":0,"queuedJobs":0}
```
