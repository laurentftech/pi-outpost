"""A first test; run with: python test_config_parser.py"""
from config_parser import parse_config

assert parse_config("name = atlas\nport = 8080\n") == {"name": "atlas", "port": 8080}
print("ok")
