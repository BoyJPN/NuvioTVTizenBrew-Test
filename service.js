var fs = require("fs");
var http = require("http");
var resultado = {};

try {
    var pasta = "/home/owner/share/NuvioLocal";

    if (!fs.existsSync(pasta)) {
        fs.mkdirSync(pasta);
    }

    fs.writeFileSync(pasta + "/teste.txt", "NUVIO_LOCAL_OK");

    resultado.armazenamento =
        fs.readFileSync(pasta + "/teste.txt", "utf8");
} catch (e) {
    resultado.armazenamento = String(e);
}

resultado.node = process.version;

var servidor = http.createServer(function(req, res) {
    res.writeHead(200, {
        "Content-Type": "application/json"
    });

    res.end(JSON.stringify(resultado, null, 2));
});

servidor.listen(8090, "127.0.0.1");