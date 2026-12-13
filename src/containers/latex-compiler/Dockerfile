# Hardened TeX Live XeLaTeX + Chinese (ctexart/Fandol) + TikZ + tcolorbox compiler container
# Designed for Cloudflare Containers (linux/amd64, basic instance: 1 GiB RAM / 4 GB disk, enableInternet: false)
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    PORT=8080 \
    TEXMFCNF="/app/texmf:" \
    HOME=/tmp

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       ca-certificates \
       fontconfig \
       texlive-xetex \
       texlive-latex-base \
       texlive-latex-recommended \
       texlive-latex-extra \
       texlive-pictures \
       texlive-fonts-recommended \
       texlive-lang-chinese \
       lmodern \
  && fc-cache -f \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/* \
       /usr/share/doc/* /usr/share/man/* /usr/share/texlive/texmf-dist/doc/*

RUN useradd --system --uid 10001 --create-home --home-dir /home/latex --shell /usr/sbin/nologin latex

WORKDIR /app
COPY --chown=latex:latex texmf.cnf /app/texmf/texmf.cnf
COPY --chown=latex:latex server.mjs /app/server.mjs

# Pre-warm fontconfig + XeLaTeX ctexart/tikz/tcolorbox caches at image build time
USER latex
ENV HOME=/home/latex
RUN mkdir -p /tmp/warmup && cd /tmp/warmup \
  && printf '%s\n' \
    '\documentclass[11pt,a4paper]{ctexart}' \
    '\usepackage{amsmath,amssymb,amsthm,mathtools,booktabs,enumitem,xcolor,fancyhdr,lastpage,array,eso-pic,tikz}' \
    '\usepackage[most]{tcolorbox}' \
    '\begin{document}预热中文数学 $\int_0^1 x^2\,dx=\frac{1}{3}$\end{document}' \
    > warmup.tex \
  && xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error warmup.tex >/dev/null \
  && rm -rf /tmp/warmup

EXPOSE 8080
CMD ["node", "/app/server.mjs"]
