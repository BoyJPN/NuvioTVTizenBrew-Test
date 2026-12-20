const fs = require("fs");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const root = "/home/owner/share/NuvioLocal";
const destino = path.join(root, "app-v1");
const hashEsperado = "86b3f25f5eff422084fffe893c2ec512923481ca6a2279d3dad0b140ffd48dd6";
const tamanhoEsperado = 17948067;

let status = "Iniciando";
let recebidos = 0;
let pronto = false;

function extrair(buffer) {
    const temporario = fs.mkdtempSync(path.join(root, "install-"));
    let offset = 0;

    while (offset + 512 <= buffer.length) {
        const header = buffer.slice(offset, offset + 512);
        if (header.every(b => b === 0)) break;

        const campo = (a, b) =>
            header.slice(a, b).toString().split("\0")[0];

        const nome = campo(0, 100);
        const prefixo = campo(345, 500);
        const relativo = prefixo ? prefixo + "/" + nome : nome;
        const tipo = campo(156, 157);
        const tamanho = parseInt(campo(124, 136).trim(), 8);
        const alvo = path.resolve(temporario, relativo);

        if (alvo !== temporario &&
            !alvo.startsWith(temporario + "/")) {
            throw new Error("Caminho invalido");
        }

        offset += 512;

        if (!Number.isSafeInteger(tamanho) ||
            tamanho < 0 ||
            offset + tamanho > buffer.length) {
            throw new Error("TAR invalido");
        }

        if (tipo === "5") {
            fs.mkdirSync(alvo, {recursive: true});
        } else if (tipo === "0" || tipo === "") {
            fs.mkdirSync(path.dirname(alvo), {recursive: true});
            fs.writeFileSync(alvo,
                buffer.slice(offset, offset + tamanho));
        } else {
            throw new Error("Tipo TAR nao suportado: " + tipo);
        }

        offset += Math.ceil(tamanho / 512) * 512;
    }

    if (!fs.existsSync(path.join(temporario, "index.html")) ||
        !fs.existsSync(path.join(temporario, "app.bundle.legacy.js"))) {
        throw new Error("Arquivos principais ausentes");
    }

    fs.writeFileSync(path.join(temporario, ".installed"), hashEsperado);
    fs.renameSync(temporario, destino);
}

function instalar() {
    status = "Baixando pacote";

    const req = http.get(
        "http://192.168.100.25:8080/NuvioLocal.tar.gz",
        res => {
            if (res.statusCode !== 200) {
                status = "Erro HTTP: " + res.statusCode;
                res.resume();
                return;
            }

            const partes = [];

            res.on("data", chunk => {
                recebidos += chunk.length;
                if (recebidos > tamanhoEsperado) {
                    res.destroy(new Error("Pacote excedeu o limite"));
                    return;
                }
                partes.push(chunk);
            });

            res.on("error", e => {
                status = "Erro: " + e.message;
            });

            res.on("end", () => {
                try {
                    const pacote = Buffer.concat(partes);
                    status = "Verificando integridade";

                    const hash = crypto.createHash("sha256")
                        .update(pacote).digest("hex");

                    if (pacote.length !== tamanhoEsperado ||
                        hash !== hashEsperado) {
                        throw new Error("Integridade invalida");
                    }

                    status = "Extraindo arquivos";
                    extrair(zlib.gunzipSync(pacote, {
                        maxOutputLength: 64 * 1024 * 1024
                    }));

                    pronto = true;
                    status = "INSTALADO";
                } catch (e) {
                    status = "Erro: " + e.message;
                }
            });
        }
    );

    req.setTimeout(30000, () => {
        req.destroy(new Error("Tempo limite excedido"));
    });

    req.on("error", e => {
        status = "Erro: " + e.message;
    });
}

const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".wasm": "application/wasm"
};

const servidor = http.createServer((req, res) => {
    if (req.url === "/__status") {
    if (pronto) {
        res.writeHead(302, {"Location": "/"});
        res.end();
        return;
    }

    const percentual = Math.floor(recebidos / tamanhoEsperado * 100);

    res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
    });

    res.end(
        '<html><head><meta charset="UTF-8">' +
        '<meta http-equiv="refresh" content="2">' +
        '</head><body style="background:#101014;color:white;text-align:center;padding-top:15%;font-family:Arial">' +
        '<h1 style="font-size:56px">Nuvio Local</h1>' +
        '<p style="font-size:28px">' +
        status.replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])) +
        '</p><h2>' + percentual + '%</h2>' +
        '<progress max="100" value="' + percentual + '" style="width:60%;height:30px"></progress>' +
        '</body></html>'
    );
    return;
}

if (!pronto) {
        res.writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        });

        res.end(JSON.stringify({
            status: status,
            recebidos: recebidos,
            total: tamanhoEsperado,
            pronto: pronto
        }));
        return;
    }

    try {
        let nome = decodeURIComponent(req.url.split("?")[0]);
        if (nome === "/") nome = "/index.html";

        const arquivo = path.resolve(destino, "." + nome);

        if (!arquivo.startsWith(destino + "/") ||
            arquivo === path.join(destino, ".installed") ||
            !fs.existsSync(arquivo) ||
            !fs.statSync(arquivo).isFile()) {
            res.writeHead(404);
            res.end("Arquivo nao encontrado");
            return;
        }

        res.writeHead(200, {
            "Content-Type": mime[path.extname(arquivo)] ||
                "application/octet-stream",
            "Content-Length": fs.statSync(arquivo).size
        });

        fs.createReadStream(arquivo).pipe(res);
    } catch (e) {
        res.writeHead(500);
        res.end("Erro interno");
    }
});

servidor.on("error", e => {
    status = "Erro servidor: " + e.message;
});

servidor.listen(8091, "127.0.0.1", () => {
    try {
        fs.mkdirSync(root, {recursive: true});

        if (fs.existsSync(path.join(destino, ".installed")) &&
            fs.readFileSync(path.join(destino, ".installed"), "utf8")
                === hashEsperado &&
            fs.existsSync(path.join(destino, "index.html"))) {
            pronto = true;
            status = "INSTALADO - ARMAZENAMENTO LOCAL";
        } else {
            instalar();
        }
    } catch (e) {
        status = "Erro: " + e.message;
    }
});