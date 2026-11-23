echo "Une carte postale du premier jour de juin!" > souvenir
chmod 644 souvenir
touch -t 202606012342 souvenir
tar -cf temps.tar souvenir
rm -f souvenir
