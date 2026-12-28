"""Generate the private gateway config from the existing site's files.
Keep site-specific routes and credentials on this host. Fail on layout drift.
"""
from pathlib import Path
import sys


def replace_one(source, needle, value):
    if source.count(needle) != 1:
        raise ValueError(f"Unexpected gateway layout at {needle!r}")
    return source.replace(needle, value)


def config(source):
    # Cookies are shared across ports. Strip the two console cookie names in
    # either order, preserving other cookies. Drop ambiguous duplicates.
    maps = ""
    previous = "$http_cookie"
    for dest in ("$without_first", "$without_second"):
        maps += r"""
    map SOURCE DEST {
        default SOURCE;
        "~^(.*?; *)?__Host-workspace(?:_nonce)?=[^;]*(?:; *)?(.*)$" "$1$2";
    }
""".replace("SOURCE", previous).replace("DEST", dest)
        previous = dest
    maps += r"""
    map $without_second $preview_cookie {
        default $without_second;
        ~__Host-workspace "";
    }
    map $uri $preview_authorization {
        default $http_authorization;
        ~^/test/(adminer|mailpit)/ "";
    }
"""
    source = replace_one(source, "http {", "http {" + maps)
    source = replace_one(source, "proxy_set_header Host $host;", """proxy_set_header Host $host;
        proxy_set_header Cookie $preview_cookie;
        proxy_set_header Authorization $preview_authorization;""")
    # The outer HTTPS proxy overwrites X-Real-IP. The login cookie is
    # forwarded only to the loopback verifier, never to the tools.
    gate = """
        location = /_workspace_google {
            internal;
            proxy_pass http://127.0.0.21:4321/api/gate;
            proxy_method GET;
            proxy_pass_request_body off;
            proxy_pass_request_headers off;
            proxy_set_header Content-Length "";
            proxy_set_header Host 127.0.0.1:4321;
            proxy_set_header X-Workspace-Peer $http_x_real_ip;
            proxy_set_header User-Agent $http_user_agent;
            proxy_set_header Cookie $http_cookie;
        }
"""
    for tool in ("mailpit", "adminer"):
        gate += f"""
        location @signin_{tool} {{
            if ($request_method !~ ^(GET|HEAD)$) {{ return 401; }}
            return 303 https://sorry-jako.eu:10443/login?next=/test/{tool}/;
        }}
"""

    def protected(tool):
        return f"""location ^~ /test/{tool}/ {{
            if ($host != sorry-jako.eu) {{ return 303 https://sorry-jako.eu/test/{tool}/; }}
            auth_request /_workspace_google;
            error_page 401 = @signin_{tool};"""

    source = replace_one(source, "location ^~ /test/mailpit/ {",
                         gate + "        " + protected("mailpit"))
    source = replace_one(source, "location ~ ^/test/(is|adminer)/ {",
                         protected("adminer") + """
            proxy_pass http://127.0.0.1:18082;
            proxy_redirect off;
        }
        location ^~ /test/is/ {""")
    for name in ("astro", "diamondfish"):
        include = f'include /etc/nginx/workspace/{name}.conf;'
        if include not in source:
            raise ValueError(f"Missing {include}")
        source = source.replace(include, f'include /etc/guard/{name}.conf;')
    return source


def generate(src, dst):
    data = {"nginx.conf": config((src / "nginx.conf").read_text())}
    for name in ("astro.conf", "diamondfish.conf"):
        data[name] = replace_one((src / name).read_text(),
                                 "proxy_set_header Host 127.0.0.1:4321;",
                                 """proxy_set_header Host 127.0.0.1:4321;
proxy_set_header Cookie $preview_cookie;""")
    for name, value in data.items():
        (dst / name).write_text(value)


if __name__ == "__main__":
    generate(Path(sys.argv[1]), Path(sys.argv[2]))
